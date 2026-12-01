/**
 * spanishmod override of the ready-room (Match Set-up / pre-game) client chat
 * handler. This file sits at the SAME path as the base game's file, so 0 A.D.
 * loads ours instead of it.
 *
 * WHY a file override (and not a runtime patch): the base class registers the
 * net handler with a *bound* reference at construction time:
 *     registerNetMessageHandler("chat", this.onClientChat.bind(this));
 * A patch applied later to ChatMessageEvents.ClientChat.prototype.onClientChat
 * is invisible to that already-captured binding, so the original (untranslated)
 * handler keeps running. Overriding the file means the constructor binds OUR
 * onClientChat directly, with translation built in. (This is exactly how the
 * in-game hook works - gui/session/chat/ChatMessageFormatPlayer.js.)
 *
 * Behavior:
 *   - My own /tr sends: append the English I typed, e.g. "que pasa (EN) what's up".
 *   - Other players' lines: let the local service decide - show the cached
 *     translation (or queue a fresh one and append it when it lands). A SKIP
 *     result (already in the target language / not translatable) leaves the
 *     line unchanged.
 *
 * In a stale hot-reload the shared gui/common/zz_spanishmod.js core may be
 * absent from this scope; in that case just show the raw line instead of
 * throwing. A full game restart always loads the shared core.
 */
ChatMessageEvents.ClientChat = class
{
	constructor(setupWindow, chatMessagesPanel)
	{
		this.chatMessagesPanel = chatMessagesPanel;

		this.usernameArgs = {};
		this.messageArgs = {};

		// TODO: Remove this global required by gui/common/
		global.colorizePlayernameByGUID = this.colorizePlayernameByGUID.bind(this);

		setupWindow.controls.netMessages.registerNetMessageHandler("chat", this.onClientChat.bind(this));
	}

	onClientChat(message)
	{
		const text = message && message.text;
		const t = (typeof g_SpanishTranslator !== "undefined") ? g_SpanishTranslator : null;
		const esc = (typeof escapeText === "function") ? escapeText(text) : (text || "");

		// SPANISH TRANSLATOR
		if (t && text)
		{
			// My own /tr sends: annotate with the English I typed.
			const mine = t.outgoing[t.norm(text)];
			if (mine)
			{
				this.addPlayerLine(message, esc + " (EN) " + mine);
				return;
			}
			// Don't translate my own plain messages - only other players'.
			let myGUID = null;
			try { myGUID = Engine.GetPlayerGUID(); } catch (e) {}
			if (!(myGUID && message.guid == myGUID) && t.isEnabled())
			{
				// Let the service decide (translate or SKIP) - no local heuristic.
				t.reloadCache();
				const key = t.norm(text);
				const tr = t.lookup("es_en", key);
				if (tr && !t.isSkip(tr))
				{
					// Same phrase under both labels is noise; collapse to one.
					this.addPlayerLine(message,
						t.isSamePhrase(tr, text) ? esc : "(EN) " + tr + " (ES) " + esc);
					return;
				}
				if (!tr)
					// Not cached yet: show the original, then append the
					// translation when the service produces it.
					t.queue("es_en", text, (line) => this.chatMessagesPanel.addText(line));
			}
			// tr === SKIP: already known to be untranslatable; fall through and
			// show the original line.
		}
		// END SPANISH TRANSLATOR

		// Fallback path (shared core absent, or a line we leave untouched):
		// format exactly like the base handler.
		this.addPlayerLine(message, esc);
	}

	// The base handler formats "<username> <message>". Kept here so the
	// translation branches above can reuse the exact same rendering.
	addPlayerLine(message, escapedMessage)
	{
		this.usernameArgs.username = this.colorizePlayernameByGUID(message.guid);
		this.messageArgs.username = setStringTags(sprintf(this.SenderFormat, this.usernameArgs), this.SenderTags);
		this.messageArgs.message = escapedMessage;
		this.chatMessagesPanel.addText(sprintf(this.MessageFormat, this.messageArgs));
	}

	colorizePlayernameByGUID(guid)
	{
		// TODO: Controllers should have the moderator-prefix
		const username = g_PlayerAssignments[guid] ? escapeText(g_PlayerAssignments[guid].name) : translate("Unknown Player");
		const playerID = g_PlayerAssignments[guid] ? g_PlayerAssignments[guid].player : -1;

		let color = "white";
		if (playerID > 0)
		{
			color = g_GameSettings.playerColor.values[playerID - 1];

			// Enlighten playercolor to improve readability
			const [h, s, l] = rgbToHsl(color.r, color.g, color.b);
			const [r, g, b] = hslToRgb(h, s, Math.max(0.6, l));

			color = rgbToGuiColor({ "r": r, "g": g, "b": b });
		}

		return coloredText(username, color);
	}
};

ChatMessageEvents.ClientChat.prototype.SenderFormat =
	translate("<%(username)s>");

ChatMessageEvents.ClientChat.prototype.MessageFormat =
	translate("%(username)s %(message)s");

ChatMessageEvents.ClientChat.prototype.SenderTags = {
	"font": "sans-bold-13"
};
