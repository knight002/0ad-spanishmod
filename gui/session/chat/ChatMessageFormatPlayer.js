/**
 * ChatMessageFormatPlayer for spanishmod - overrides the base game version.
 *
 * Adds live chat translation for the in-game (session) page:
 *   - Incoming Spanish messages are shown translated as:  <user> (EN) <english> (ES) <original>
 *   - A phrase already in the local cache is translated instantly.
 *   - A brand-new phrase is shown as-is first, queued to the local translation
 *     service, then the line is updated in place once the translation lands.
 *
 * The shared SpanishTranslator + /tr core live in gui/common/zz_spanishmod.js
 * (loaded by both the session and the ready-room pages). This file only adds
 * the session-specific incoming hook.
 *
 * Hot-reload caveat: 0 A.D. "reload page" re-runs only the changed file in a
 * fresh scope and does NOT re-run a newly added gui/common file, and it cannot
 * drop a lingering timer from a previously loaded (now deleted) file. So in a
 * stale session, g_SpanishTranslator can be undefined here. If the shared
 * script has not loaded into this scope, create the translator here as a
 * fallback (same class, so behaviour is identical) and keep a no-op poller so
 * any stale poll timer references a defined global instead of throwing. A full
 * game restart always uses the shared gui/common copy.
 */
if (typeof g_SpanishTranslator === "undefined" || !g_SpanishTranslator) {
	if (typeof SpanishTranslator === "function")
		g_SpanishTranslator = new SpanishTranslator();
	else
		g_SpanishTranslator = {
			"cache": { "es_en": {}, "en_es": {} },
			"pending": [],
			"outgoing": {},
			"reloadCache": function () {
				try {
					if (Engine.FileExists("moddata/spanishmod/dictionary.json")) {
						const d = Engine.ReadJSONFile("moddata/spanishmod/dictionary.json") || {};
						this.cache.es_en = d.es_en || {};
						this.cache.en_es = d.en_es || {};
					}
				} catch (e) {}
			},
			"isEnabled": function () { return true; },
			"norm": function (text) {
				if (!text) return "";
				let t = String(text).toLowerCase().trim();
				if (t.normalize) t = t.normalize("NFKD").replace(/[\u0300-\u036f]/g, "");
				return t.replace(/\s+/g, " ").replace(/^[.,!?;:¿¡]+|[.,!?;:¿¡]+$/g, "");
			},
			"isSpanish": function () { return false; },
			"lookup": function (dir, key) { return (this.cache[dir] && this.cache[dir][key]) || null; },
			"queue": function () {},
		};
	if (typeof spanishmodPollPending !== "function")
		spanishmodPollPending = function () {
			if (g_SpanishTranslator.pending.length)
				g_SpanishTranslator.reloadCache();
			setTimeout(spanishmodPollPending, 1000);
		};
}

/**
 * This class interprets the given message as a chat text sent by a player to a selected addressee.
 * It supports the /me command, translation and acoustic notification.
 */
class ChatMessageFormatPlayer
{
	constructor()
	{
		this.AddresseeTypes = [];
	}

	registerAddresseeTypes(types)
	{
		this.AddresseeTypes = this.AddresseeTypes.concat(types);
	}

	parse(msg)
	{
		if (!msg.text)
			return "";

		let isMe = msg.text.startsWith("/me ");
		if (!isMe && !this.parseMessageAddressee(msg))
			return "";

		isMe = msg.text.startsWith("/me ");
		if (isMe)
			msg.text = msg.text.substr("/me ".length);

		// Translate or escape text
		if (!msg.text)
			return "";

		// SPANISH TRANSLATOR: set when an incoming phrase was queued for
		// translation and its chat line should be updated in place later.
		let pendingKey = null;

		if (msg.translate)
		{
			msg.text = translate(msg.text);
			if (msg.translateParameters)
			{
				const parameters = msg.parameters || {};
				translateObjectKeys(parameters, msg.translateParameters);
				msg.text = sprintf(msg.text, parameters);
			}
		}
		else
		{
		// SPANISH TRANSLATOR: translate incoming Spanish (cache-first, queue on miss)
		// Guard: in a stale hot-reload the gui/common/zz_spanishmod.js file may not
		// have been loaded into this page scope; if so, just show the raw line
		// instead of throwing. A full game restart always loads it.
		let displayText = msg.text;
		if (typeof g_SpanishTranslator !== "undefined" && g_SpanishTranslator)
		{
			// Refresh the cache once per message (event-driven, cheap, and always
			// reflects the latest output of the local service). The service writes
			// atomically, so this read can never see a partial file.
			g_SpanishTranslator.reloadCache();
			const isLocal = (msg.guid == Engine.GetPlayerGUID()) || (msg.guid == "local");
			if (isLocal)
			{
				// My own outgoing (e.g. sent via /tr): annotate with the English
				// I typed, e.g. "que pasa (EN) what's up".
				const okey = g_SpanishTranslator.norm(msg.text);
				const english = g_SpanishTranslator.outgoing[okey];
				if (english)
					displayText = msg.text + " (EN) " + english;
			}
			else if (g_SpanishTranslator.isEnabled())
			{
				// Everyone else's line: let the service decide. No local
				// language heuristic - the LLM translates it if it's
				// translatable, or marks it SKIP (in which case we leave the
				// line alone).
				const key = g_SpanishTranslator.norm(msg.text);
				const translation = g_SpanishTranslator.lookup("es_en", key);
				if (translation && !g_SpanishTranslator.isSkip(translation))
					// formatBidir collapses to the single phrase when the model
					// returned the source verbatim (e.g. an English line), so we
					// don't show "(EN) foo (ES) foo".
					displayText = g_SpanishTranslator.formatBidir("es_en", translation, msg.text);
				else if (!translation)
				{
					g_SpanishTranslator.queue("es_en", msg.text);
					pendingKey = key;
				}
				// translation === SKIP: already known to be untranslatable,
				// show the original line as-is.
			}
		}
		// END SPANISH TRANSLATOR

		msg.text = escapeText(displayText);

			const userName = g_PlayerAssignments[Engine.GetPlayerGUID()].name;
			if (userName != g_PlayerAssignments[msg.guid].name &&
			    msg.text.toLowerCase().indexOf(splitRatingFromNick(userName).nick.toLowerCase()) != -1)
				soundNotification("nick");
		}

		// GUID for players, playerID for AIs
		const coloredUsername = msg.guid != -1 ? colorizePlayernameByGUID(msg.guid) : colorizePlayernameByID(msg.player);
		const userTag = sprintf(translate("<%(user)s>"), { "user": coloredUsername });

		const result = {
			"text": sprintf(translate(this.strings[isMe ? "me" : "regular"][msg.context ? "context" : "no-context"]), {
				"message": msg.text,
				"context": msg.context ? translateWithContext("chat message context", msg.context) : "",
				"user": coloredUsername,
				"userTag": userTag
			})
		};

		// SPANISH TRANSLATOR: attach the freshly-built line to the pending update
		// so it can be refreshed in place once the translation arrives.
		if (pendingKey)
		{
			const p = g_SpanishTranslator.pending[g_SpanishTranslator.pending.length - 1];
			if (p && p.key === pendingKey)
			{
				p.line = result;
				p.userTag = userTag;
				p.context = msg.context;
			}
		}
		// END SPANISH TRANSLATOR

		return result;
	}

	/**
	 * Checks if the current user is an addressee of the chatmessage sent by another player.
	 * Sets the context and potentially addresseeGUID of that message.
	 * Returns true if the message should be displayed.
	 */
	parseMessageAddressee(msg)
	{
		if (!msg.text.startsWith('/'))
			return true;

		// Split addressee command and message-text
		msg.cmd = msg.text.split(/\s/)[0];
		msg.text = msg.text.substr(msg.cmd.length + 1);

		// GUID is "local" in single-player, some string in multiplayer.
		// Chat messages sent by the simulation (AI) come with the playerID.
		const senderID = msg.player ? msg.player : (g_PlayerAssignments[msg.guid] || msg).player;

		const isSender = msg.guid ?
			msg.guid == Engine.GetPlayerGUID() :
			senderID == Engine.GetPlayerID();

		// Parse private message
		const isPM = msg.cmd == "/msg";
		let addresseeGUID;
		if (isPM)
		{
			addresseeGUID = this.matchUsername(msg.text);
			const addressee = g_PlayerAssignments[addresseeGUID];
			if (!addressee)
			{
				if (msg.player === undefined)
					warn("Couldn't find chat message receiver: " + msg.text);
				return false;
			}
			msg.text = msg.text.substr(addressee.name.length + 1);
		}

		// Set context string
		const addresseeType = this.AddresseeTypes.find(type => type.command == msg.cmd);
		if (!addresseeType)
		{
			if (isSender)
				warn("Unknown chat command: " + msg.cmd);
			return false;
		}
		msg.context = addresseeType.context;

		// For observers only permit public- and observer-chat and PM to observers
		if (msg.player === undefined && isPlayerObserver(senderID))
		{
			if (isPM && !g_IsObserver)
			{
				warn("Received unexpected private chat message from observer " +
					g_PlayerAssignments[msg.guid]?.name +
					" to active player " +
					g_PlayerAssignments[addresseeGUID]?.name);
				return false;
			}

			if (!isPM && msg.cmd != "/observers")
			{
				warn("Received unexpected chat message from observer " +
					g_PlayerAssignments[msg.guid]?.name + " to " + msg.cmd);
				return false;
			}
		}

		// We already should only be receiving messages that are meant for us. The following
		// consistency check rejects a message only if it was manipulated by the sender or if it
		// was sent before a relevant simulation change occurred.
		const visible = isSender || (addresseeType.isAddressee(senderID, Engine.GetPlayerID()) &&
			(!isPM || addresseeGUID === Engine.GetPlayerGUID()));
		msg.isVisiblePM = isPM && visible;

		return visible;
	}

	/**
	 * Returns the guid of the user with the longest name that is a prefix of the given string.
	 */
	matchUsername(text)
	{
		if (!text)
			return "";

		let match = "";
		let playerGUID = "";
		for (const guid in g_PlayerAssignments)
		{
			const pName = g_PlayerAssignments[guid].name;
			if (text.startsWith(pName) && pName.length > match.length)
			{
				match = pName;
				playerGUID = guid;
			}
		}
		return playerGUID;
	}
}

/**
 * Chatmessage shown after commands like /me or /enemies.
 */
ChatMessageFormatPlayer.prototype.strings = {
	"regular": {
		"context": markForTranslation("(%(context)s) %(userTag)s %(message)s"),
		"no-context": markForTranslation("%(userTag)s %(message)s")
	},
	"me": {
		"context": markForTranslation("(%(context)s) * %(user)s %(message)s"),
		"no-context": markForTranslation("* %(user)s %(message)s")
	}
};
