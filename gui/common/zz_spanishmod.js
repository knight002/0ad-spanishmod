/**
 * spanishmod - shared translation core.
 *
 * Loaded in gui/common/ so BOTH the in-game session page and the pre-match
 * "ready room" (Match Set-up) page see the same SpanishTranslator and /tr
 * handling. Each page is a separate JS scope, so this file runs once per page.
 *
 * Page-agnostic:
 *   - send uses g_Chat (session) or Engine.SendNetworkChat (ready room)
 *   - feedback uses addChatMessage (session) or the chatText panel (ready room)
 *   - /tr is registered as a network command (ready room + session send path)
 *     AND a session chat submit handler (so it can carry the selected addressee)
 *   - incoming ready-room Spanish is translated by overriding the ClientChat
 *     file (gui/gamesetup/.../ChatMessages/ClientChat.js);
 *   - incoming in-game Spanish is translated in ChatMessageFormatPlayer
 *
 * The cache + queue live in moddata/spanishmod/ and are served by
 * translate_service.py (see README). The game JS has no network access; it
 * only reads/writes those files.
 */

class SpanishTranslator {
	constructor() {
		this.cache = { "es_en": {}, "en_es": {} };
		this.pending = [];
		this.queueSeq = 0;
		// Session-lifetime dedupe: keys already written to the queue this page
		// load. queue() only dedupes against `pending` (entries expire after 15s)
		// and the engine cache (whose parse can fail while the service rewrites
		// the file), so without this the same phrase gets re-queued over and over
		// ("d" x9, "lol" x9 in one session), wasting inference on every queue
		// file the service processes. With it, each phrase is queued at most once
		// per session regardless of cache state.
		this.queuedKeys = {};
		// norm(spanish I sent via /tr) -> original english, so my own outgoing
		// lines can show "que pasa (EN) what's up".
		this.outgoing = {};
		this.reloadCache();
	}

	get dictPath() { return "moddata/spanishmod/dictionary.json"; }

	// Cache value used when the service decided a phrase is not translatable
	// (already in the target language, or gibberish). JS leaves such lines
	// unchanged. Must match SKIP_MARKER in translate_service.py.
	static SKIP = "###SPANISHMOD_SKIP###";

	isSkip(value) {
		return value === SpanishTranslator.SKIP;
	}

	// True when two phrases are effectively the same text (ignoring case and
	// surrounding punctuation/whitespace). Used to avoid the useless
	// "(EN) foo (ES) foo" display when the LLM returned the source verbatim.
	isSamePhrase(a, b) {
		if (!a || !b) return false;
		const clean = (s) => String(s).toLowerCase().replace(/^[.,!?;:¿¡\s]+|[.,!?;:¿¡\s]+$/g, "");
		return clean(a) === clean(b);
	}

	// Display form for a translated incoming line.
	//   Normal:   "(EN) <english> (ES) <spanish>"  (dir es_en)
	//   Verbatim: just "<spanish>"                  (when the model returned
	//             the source unchanged - no point showing the same phrase
	//             under both labels)
	formatBidir(dir, translation, original) {
		if (this.isSamePhrase(translation, original))
			return String(original);
		const tr = dir === "es_en" ? "(EN) " : "(ES) ";
		const src = dir === "es_en" ? "(ES) " : "(EN) ";
		return tr + translation + " " + src + original;
	}

	isEnabled() {
		try {
			return Engine.ConfigDB_GetValue("user", "spanishmod.translate.incoming") !== "false";
		} catch (e) { return true; }
	}

	setEnabled(on) {
		try {
			Engine.ConfigDB_CreateAndSaveValue("user", "spanishmod.translate.incoming", String(!!on));
		} catch (e) {}
	}

	reloadCache() {
		try {
			if (Engine.FileExists(this.dictPath)) {
				const d = Engine.ReadJSONFile(this.dictPath) || {};
				this.cache.es_en = d.es_en || {};
				this.cache.en_es = d.en_es || {};
			}
		} catch (e) {}
	}

	// MUST produce the same key as translate_service.py's norm().
	norm(text) {
		if (!text) return "";
		let t = String(text).toLowerCase().trim();
		if (t.normalize)
			t = t.normalize("NFKD").replace(/[\u0300-\u036f]/g, "");
		t = t.replace(/\s+/g, " ").replace(/^[.,!?;:¿¡]+|[.,!?;:¿¡]+$/g, "");
		return t;
	}

	lookup(dir, key) {
		// Returns the cached value, or null if the key is absent. A cached
		// SKIP marker is a valid (non-null) value - callers decide how to act.
		const bucket = this.cache[dir];
		if (!bucket || !(key in bucket)) return null;
		return bucket[key];
	}

	// SHARED decision for an INCOMING chat line, used by BOTH the in-game hook
	// (gui/session/chat/ChatMessageFormatPlayer.js) and the ready-room hook
	// (gui/gamesetup/.../ChatMessages/ClientChat.js). Returns:
	//   { "display": <line body to show now, NOT escaped>,
	//     "pending": <bool - true when a fresh phrase was not cached and the
	//                 translation will arrive later> }
	// The caller escapes "display" at ITS OWN point (in-game escapes once before
	// the overlay; the ready room escapes once before addText) and, if "pending",
	// queues the phrase and wires its page-specific later update (append in the
	// ready room, in-place line update in-game).
	// Rules (no local language heuristic - the service decides translate/SKIP):
	//   my own line            -> annotate /tr sends with the English I typed,
	//                             else show as-is (never translate my own text)
	//   translation disabled   -> show as-is
	//   other player, cached   -> translation (collapsed if verbatim)
	//   other player, not yet  -> show as-is, pending (queue)
	//   other player, SKIP     -> show as-is (already the target language /
	//                             gibberish; the SKIP is cached so it's a no-op)
	incomingLine(text, guid, dir) {
		dir = dir || "es_en";
		// CRASH-SAFETY: this is called from inside the chat handler (onClientChat
		// / parse). If ANYTHING here throws - e.g. the engine fails to parse a
		// too-large dictionary.json - we must NOT let the exception escape into
		// the game's chat rendering (that took down the ready-room chat). So the
		// whole decision degrades to "show the original line" on any error.
		try {
			let myGUID = null;
			try { myGUID = Engine.GetPlayerGUID(); } catch (e) {}
			const isOwn = (guid === "local") || (myGUID != null && guid == myGUID);
			if (isOwn) {
				const mine = this.outgoing[this.norm(text)];
				return mine ? { "display": text + " (EN) " + mine, "pending": false }
				            : { "display": text, "pending": false };
			}
			if (!this.isEnabled())
				return { "display": text, "pending": false };
			// Let the service decide (translate or SKIP) - no local heuristic.
			this.reloadCache();
			const key = this.norm(text);
			const tr = this.lookup(dir, key);
			if (tr && !this.isSkip(tr))
				// formatBidir collapses to the plain phrase when the model
				// returned the source verbatim (no "(EN) foo (ES) foo" noise).
				return { "display": this.formatBidir(dir, tr, text), "pending": false };
			if (!tr)
				return { "display": text, "pending": true }; // show original; queue later
			// tr === SKIP: already known to be untranslatable; leave as-is.
			return { "display": text, "pending": false };
		} catch (e) {
			// Never let a translation failure break the chat UI.
			return { "display": text, "pending": false };
		}
	}

	// Common Spanish words (accents stripped) that essentially never appear in
	// an English sentence. Used to detect unaccented Spanish chat lines.
	// Kept to words with no common English meaning so short English chat
	// ("go", "gg", "ok", "me", "no", "spec") is never misread.
	static ES_WORDS = {
		"hola":1, "adios":1, "chao":1, "saludos":1,
		"que":1, "como":1, "cuando":1, "donde":1, "cuales":1, "cuanto":1,
		"cuanta":1, "cuantos":1, "cuantas":1, "cual":1, "quien":1, "quienes":1,
		"porque":1, "asi":1, "aqui":1, "ahi":1, "luego":1, "despues":1,
		"antes":1, "ahora":1, "mismo":1, "pues":1, "pero":1,
		"tambien":1, "igualmente":1, "igual":1, "nada":1, "todo":1, "todos":1,
		"todas":1, "mucha":1, "mucho":1, "poco":1, "pocos":1, "poca":1,
		"juego":1, "jugar":1, "jugando":1, "jugamos":1, "jugadores":1,
		"vamos":1, "venga":1, "vengan":1,
		"puedo":1, "puedes":1, "pueden":1, "puede":1, "poder":1,
		"quiero":1, "quieres":1, "quiere":1, "queremos":1,
		"hago":1, "haces":1, "hacemos":1, "hacen":1, "hacer":1,
		"poner":1, "ponemos":1, "pongo":1, "pones":1, "ponte":1,
		"joder":1, "jodido":1, "jodida":1, "jodes":1,
		"nuevo":1, "nueva":1, "nuevos":1, "nuevas":1,
		"rapido":1, "rapida":1, "lento":1, "lenta":1,
		"grande":1, "peque":1, "fuerte":1, "debil":1,
		"mejor":1, "peor":1, "bueno":1, "buena":1, "malo":1, "mala":1,
		"facil":1, "dificil":1, "claro":1,
		"siempre":1, "nunca":1,
		"para":1, "por":1, "con":1, "sin":1, "entre":1, "hacia":1,
		"hasta":1, "desde":1,
		"tengo":1, "tienes":1, "tiene":1, "tenemos":1, "tienen":1, "tener":1,
		"dame":1, "dalo":1, "dan":1, "dar":1,
		"es":1, "soy":1, "somos":1, "eres":1, "son":1,
		"anda":1, "andando":1, "correr":1, "corre":1,
		"ganar":1, "gano":1, "ganas":1, "ganamos":1, "ganaron":1,
		"perder":1, "pierdo":1, "pierdes":1, "perdimos":1,
		"victoria":1, "derrota":1, "momento":1,
		"pienso":1, "pensar":1, "pensamos":1, "creo":1, "crees":1, "creemos":1,
		"equipo":1, "equipos":1, "mapa":1, "mapas":1, "pueblo":1,
		"gracias":1, "amigo":1, "amigos":1, "amiga":1,
	};

	isSpanish(text) {
		if (!text || typeof text !== "string") return false;
		// Accents are a strong, unambiguous signal.
		if (/[áéíóúñ¿¡]/.test(text)) return true;
		const words = this.norm(text).split(" ").filter(Boolean);
		if (!words.length) return false;
		let hits = 0;
		for (const w of words)
			if (SpanishTranslator.ES_WORDS[w] || this.cache.es_en[w]) hits++;
		// Require at least one hit AND a majority-ish share so short English
		// chat ("go", "gg", "ok") is never misread, while unaccented Spanish
		// ("un momento", "pienso que otro juego") is.
		if (hits === 0) return false;
		return (hits / words.length) > 0.2;
	}

	queue(dir, text, render) {
		const key = this.norm(text);
		if (!key) return;
		if (this.lookup(dir, key)) return;
		// Session-lifetime dedupe: never write a second queue file for a phrase
		// already queued this page load, even if its pending entry expired or
		// the engine's cache read failed (the service caches the result from the
		// first queue file; later occurrences hit the cache via lookup()).
		const dedupeKey = dir + "|" + key;
		if (this.queuedKeys[dedupeKey]) return;
		this.queuedKeys[dedupeKey] = true;
		this.queueSeq++;
		const id = this.queueSeq + "-" + Date.now();
		try {
			Engine.WriteJSONFile("moddata/spanishmod/queue_" + id + ".json",
				{ "id": id, "dir": dir, "text": text });
		} catch (e) {}
		this.pending.push({ "dir": dir, "key": key, "text": text, "line": null, "userTag": "", "render": render, "started": Date.now() });
	}

	// Called by the poll loop once a queued phrase has a result. If the result
	// is the SKIP marker (the service decided the phrase is not translatable -
	// already in the target language, or gibberish), just drop the pending
	// entry and leave the original line untouched. Otherwise show the
	// translation. "p.render" is an optional callback(lineText) used by the
	// ready room; the in-game path instead sets p.line and calls g_Chat's
	// overlay refresh.
	resolvePending(p, translation) {
		const idx = this.pending.indexOf(p);
		if (idx >= 0) this.pending.splice(idx, 1);
		if (this.isSkip(translation) || this.isSamePhrase(translation, p.text))
			return; // not translatable, or verbatim - leave the original line as-is
		if (p.render) {
			const esc = (typeof escapeText === "function") ? escapeText(p.text) : p.text;
			p.render(this.formatBidir(p.dir, translation, esc));
			return;
		}
		if (p.line) {
			const esc = (typeof escapeText === "function") ? escapeText(p.text) : p.text;
			const prefix = p.context ? "(" + p.context + ") " : "";
			const lineText = prefix + p.userTag + " " + this.formatBidir(p.dir, translation, esc);
			const rawText = p.line.text; // the untranslated line still stored now
			p.line.text = lineText;
			if (typeof g_Chat !== "undefined" && g_Chat) {
				// On-screen overlay refresh (already what we did before).
				if (g_Chat.ChatOverlay)
					g_Chat.ChatOverlay.displayChatMessages();
				// In-game chat WINDOW (the scrollable history): it holds its own
				// string copy (ChatHistory.chatMessages[i].txt), captured at
				// arrival time, so refresh the matching entry in place. Matching
				// by the pre-update text is order-independent (the history entry
				// is pushed after parse() returns, so we can't grab it by ref).
				if (g_Chat.ChatHistory && g_Chat.ChatHistory.chatMessages) {
					for (const h of g_Chat.ChatHistory.chatMessages)
						if (h.txt === rawText)
							h.txt = lineText;
					g_Chat.ChatHistory.displayChatHistory();
				}
			}
		}
	}

	markOutgoing(spanish, english) {
		const key = this.norm(spanish);
		if (key)
			this.outgoing[key] = english;
	}
}

const g_SpanishTranslator = new SpanishTranslator();

// ---- page-agnostic helpers -------------------------------------------------

function spanishmodNotify(lines) {
	if (typeof lines === "string")
		lines = [lines];
	// Session page: use addChatMessage system lines.
	if (typeof addChatMessage === "function") {
		for (const text of lines)
			addChatMessage({ "type": "system", "text": text });
		return;
	}
	// Ready room: append to the chat list (status style). chatText is a list
	// GUI object; addItem is its method (ChatMessagesPanel uses it too).
	try {
		const panel = Engine.GetGUIObjectByName("chatText");
		if (panel && panel.addItem)
			for (const text of lines)
				panel.addItem("== " + text);
	} catch (e) {}
}

function spanishmodSend(text) {
	// Session page: submit through the normal chat (keeps addressee + echo).
	if (typeof g_Chat !== "undefined" && g_Chat && g_Chat.submitChat) {
		g_Chat.submitChat(text);
		return;
	}
	// Ready room: send over the net client.
	if (Engine.HasNetClient && Engine.HasNetClient())
		Engine.SendNetworkChat(text);
}

// ---- /tr core (shared by session submit-handler and ready-room net command) --
// sendFn(text) performs the send; defaults to spanishmodSend. The session passes
// a sender that also carries the selected addressee.

function spanishmodTranslate(arg, sendFn) {
	const t = g_SpanishTranslator;
	const send = sendFn || spanishmodSend;

	if (arg === "on") {
		t.setEnabled(true);
		spanishmodNotify("spanishmod: incoming Spanish auto-translation ON");
		return;
	}
	if (arg === "off") {
		t.setEnabled(false);
		spanishmodNotify("spanishmod: incoming Spanish auto-translation OFF");
		return;
	}
	if (arg === "help" || arg === "?")
		arg = "";
	if (arg === "status") {
		spanishmodNotify("spanishmod: incoming auto-translation " + (t.isEnabled() ? "ON" : "OFF") +
			" | cache: " + Object.keys(t.cache.es_en).length + " es->en, " +
			Object.keys(t.cache.en_es).length + " en->es");
		return;
	}
	if (arg === "") {
		spanishmodNotify([
			"spanishmod help:",
			"  /tr <english text> - send to chat, translated to Spanish",
			"  /tr on / /tr off - auto-translate incoming Spanish (default ON)",
			"  /tr status - show status and cache size",
		]);
		return;
	}

	// "/tr <english text>": translate EN -> ES and send the Spanish.
	const key = t.norm(arg);
	const spanish = t.lookup("en_es", key);
	if (spanish && !t.isSkip(spanish)) {
		t.markOutgoing(spanish, arg);
		send(spanish);
		return;
	}
	if (t.isSkip(spanish)) {
		// Service decided this is not translatable (e.g. "gg", "lol", already
		// Spanish) - just send the original text.
		send(arg);
		return;
	}

	// Not cached: queue it, then send once the local service has translated it
	// (or decided to SKIP, in which case send the original text).
	const started = Date.now();
	const maxWait = 8000;
	t.queue("en_es", arg);
	const poll = () => {
		t.reloadCache();
		const result = t.lookup("en_es", key);
		if (result && !t.isSkip(result)) {
			t.markOutgoing(result, arg);
			send(result);
			return;
		}
		if (t.isSkip(result)) {
			send(arg);
			return;
		}
		if (Date.now() - started > maxWait) {
			spanishmodNotify("spanishmod: translation not ready (is translate_service.py running?)");
			return;
		}
		setTimeout(poll, 250);
	};
	setTimeout(poll, 250);
}

function spanishmodPollPending() {
	const t = g_SpanishTranslator;
	if (!t.pending.length) {
		setTimeout(spanishmodPollPending, 1000);
		return;
	}
	t.reloadCache();
	for (let i = t.pending.length - 1; i >= 0; --i) {
		const p = t.pending[i];
		const translation = t.lookup(p.dir, p.key);
		if (translation)
			t.resolvePending(p, translation);
		else if (Date.now() - p.started > 15000)
			t.pending.splice(i, 1);
	}
	setTimeout(spanishmodPollPending, 500);
}

// Session submit handler: intercepts "/tr ..." (with the selected addressee)
// and returns true so the rest of the chat-submit chain is skipped.
function spanishmodSessionTr(text, command) {
	if (typeof text !== "string" || !text.startsWith("/tr"))
		return false;
	const rest = text.substr(3);
	if (rest !== "" && !rest.startsWith(" "))
		return false; // not the /tr command (e.g. "/trouble")
	spanishmodTranslate(rest.trim(), (toSend) => {
		if (typeof g_Chat !== "undefined" && g_Chat && g_Chat.submitChat)
			g_Chat.submitChat(toSend, command || "");
		else
			spanishmodSend(toSend);
	});
	return true;
}

// ---- wiring (each hook is idempotent) ---------------------------------------
// CRITICAL: gui/common/*.js load in ALPHABETICAL order and setTimeout is only
// defined by timer.js (which sorts AFTER "spanishmod.js"). So this file MUST be
// named so it loads after timer.js (see "zz_spanishmod.js") OR, as a backstop,
// the synchronous hooks below must never depend on setTimeout. The registration
// of /tr and the incoming-chat hook are pure synchronous work, so run them
// FIRST, unconditionally; only the retry loop / poller need a timer, and those
// are guarded so a missing setTimeout can't abort the core wiring.
(function spanishmodWire() {
	// Register /tr as a network command. The ready room's send path is
	// ChatInputPanel.onPress -> executeNetworkCommand -> g_NetworkCommands; the
	// session also registers executeNetworkCommand as a submit handler, so this
	// covers both. (The session additionally gets a submit handler below so it
	// can carry the selected addressee.)
	const wireNetCommand = () => {
		if (typeof g_NetworkCommands !== "undefined" && g_NetworkCommands &&
		    !g_NetworkCommands["/tr"]) {
			g_NetworkCommands["/tr"] = (argument) => spanishmodTranslate(String(argument || "").trim());
			print("spanishmod: /tr command registered");
		}
	};

	// NOTE: ready-room INCOMING translation is NOT wired here. The base
	// ClientChat class binds this.onClientChat at construction time, so a
	// runtime prototype patch (applied after the fact) is never seen by the
	// already-bound net handler. Instead we override the file itself -
	// gui/gamesetup/.../ChatMessages/ClientChat.js - so the constructor binds
	// our translated onClientChat directly (same pattern as the in-game hook).

	// Session: register a chat submit handler so /tr can send to the selected
	// addressee. unshift so it runs before executeNetworkCommand/submitChat.
	// No-op on the ready room (g_Chat does not exist there).
	const wireSessionSubmitHandler = () => {
		if (typeof g_Chat !== "undefined" && g_Chat && g_Chat.ChatInput &&
		    g_Chat.ChatInput.chatSubmitHandlers) {
			const handlers = g_Chat.ChatInput.chatSubmitHandlers;
			if (handlers.indexOf(spanishmodSessionTr) === -1)
				handlers.unshift(spanishmodSessionTr);
			print("spanishmod: /tr session submit handler registered");
		}
	};

	// Synchronous wiring: do it NOW (no timer required) so it always runs.
	wireNetCommand();
	wireSessionSubmitHandler();

	// Best-effort on-disk status so we can confirm, after a test, which hooks
	// applied in which page (print() does not reach the log).
	const writeStatus = () => {
		try {
			const st = {
				"netCommand": (typeof g_NetworkCommands !== "undefined" && g_NetworkCommands && !!g_NetworkCommands["/tr"]),
				"readyRoomIncoming": (typeof ChatMessageEvents !== "undefined" && !!ChatMessageEvents && !!ChatMessageEvents.ClientChat && typeof ChatMessageEvents.ClientChat.prototype.addPlayerLine === "function"),
				"sessionSubmitHandler": (typeof g_Chat !== "undefined" && !!g_Chat && !!g_Chat.ChatInput && !!g_Chat.ChatInput.chatSubmitHandlers && g_Chat.ChatInput.chatSubmitHandlers.indexOf(spanishmodSessionTr) !== -1),
				"hasSetTimeout": (typeof setTimeout === "function"),
				"time": Date.now()
			};
			Engine.WriteJSONFile("moddata/spanishmod/wiring_status.json", st);
		} catch (e) {}
	};
	writeStatus();

	// Timer-backed work (poller + retry loop) needs setTimeout, which only
	// exists once timer.js has loaded. Guard so its absence can never abort
	// the registration above.
	if (typeof setTimeout !== "function") {
		print("spanishmod: setTimeout unavailable at load; core /tr + incoming hooks still registered");
		return;
	}

	// Start the poller immediately; it is a no-op until something is pending.
	setTimeout(spanishmodPollPending, 1000);

	// Retry the (idempotent) hooks for ~6s so we also catch globals that are
	// created after this script runs (g_Chat in session.js, the ready-room
	// ChatMessageEvents after the panel builds). Non-applicable hooks simply
	// no-op on each pass.
		let attempts = 12;
		const tick = () => {
			wireNetCommand();
			wireSessionSubmitHandler();
			writeStatus();
			if (attempts-- > 0)
				setTimeout(tick, 500);
		};
		setTimeout(tick, 500);
})();
