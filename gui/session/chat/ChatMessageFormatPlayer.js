/**
 * ChatMessageFormatPlayer for spanishmod - 0.28.0 compatible
 * Modified to translate Spanish chat messages to English
 */

/**
 * Spanish Translator Module
 * Detects Spanish text and provides basic translation to English
 */
class SpanishTranslator {
    constructor() {
        this.spanishWords = {
            "hola": "hello",
            "adios": "goodbye",
            "gracias": "thank you",
            "por favor": "please",
            "si": "yes",
            "no": "no",
            "buenos dias": "good morning",
            "buenas tardes": "good afternoon",
            "buenas noches": "good night",
            "lo siento": "sorry",
            "perdon": "excuse me",
            "ayuda": "help",
            "atacar": "attack",
            "defensa": "defense",
            "soldado": "soldier",
            "arquero": "archer",
            "caballo": "horse",
            "infanteria": "infantry",
            "ejercito": "army",
            "enemigo": "enemy",
            "amigo": "friend",
            "aliado": "ally",
            "victoria": "victory",
            "derrota": "defeat",
            "construir": "build",
            "edificio": "building",
            "casa": "house",
            "muro": "wall",
            "torre": "tower",
            "recurso": "resource",
            "madera": "wood",
            "piedra": "stone",
            "metal": "metal",
            "comida": "food",
            "oro": "gold",
            "ir": "go",
            "venir": "come",
            "estar": "be",
            "tener": "have",
            "querer": "want",
            "poder": "can",
            "hacer": "do",
            "decir": "say",
            "ver": "see",
            "dar": "give",
            "saber": "know",
            "aqui": "here",
            "alli": "there",
            "ahora": "now",
            "despues": "later",
            "antes": "before",
            "mucho": "much",
            "poco": "little",
            "grande": "big",
            "pequeno": "small",
            "bueno": "good",
            "malo": "bad",
            "nuevo": "new",
            "viejo": "old",
            "don-de": "where",
            "cuando": "when",
            "por que": "why",
            "quien": "who",
            "que": "what",
            "como": "how",
            "vamos": "let's go",
            "necesito": "I need",
            "tengo": "I have",
            "voy": "I go",
            "estoy": "I am",
            "eres": "you are",
            "es": "is",
            "son": "are",
            "nosotros": "we",
            "vosotros": "you all",
            "ellos": "they",
            "mira": "look",
            "cuidado": "careful",
            "rapido": "fast",
            "lento": "slow",
            "fuerte": "strong",
            "debil": "weak",
            "bien": "well",
            "mal": "badly",
            "tambien": "also",
            "solo": "only",
            "todos": "all",
            "nada": "nothing",
            "algo": "something",
            "alguien": "someone",
            "nadie": "nobody",
            "siempre": "always",
            "nunca": "never",
            "ya": "already",
            "aun": "still"
        };
    }

    isSpanish(text) {
        if (!text || typeof text !== "string") return false;
        const lowerText = text.toLowerCase();
        const spanishChars = /[áéíóúñ¿¡]/;
        if (spanishChars.test(text)) return true;
        const words = lowerText.split(/\s+/);
        let spanishWordCount = 0;
        for (let i = 0; i < words.length; i++) {
            const word = words[i];
            const cleanWord = word.replace(/[.,!?;:]$/, "");
            if (this.spanishWords[cleanWord]) spanishWordCount++;
        }
        return words.length > 0 && (spanishWordCount / words.length) > 0.3;
    }

    translate(text) {
        if (!text || typeof text !== "string") return text;
        let result = text;
        for (let key in this.spanishWords) {
            if (!this.spanishWords.hasOwnProperty(key)) continue;
            const spanish = key;
            const english = this.spanishWords[key];
            try {
                const regex = new RegExp(spanish.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), "gi");
                result = result.replace(regex, english);
            } catch(e) {
                // Skip invalid regex patterns
            }
        }
        return result;
    }
}

const g_SpanishTranslator = new SpanishTranslator();

/**
 * This class interprets the given message as a chat text sent by a player to a selected addressee.
 * It supports the /me command, translation and acoustic notification.
 */
class ChatMessageFormatPlayer {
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
			// SPANISH TRANSLATOR MODIFICATION START
			if (g_SpanishTranslator.isSpanish(msg.text))
			{
				const originalText = msg.text;
				const translated = g_SpanishTranslator.translate(msg.text);
				if (translated !== msg.text)
				{
					msg.text = "(ES) " + originalText + " -> (EN) " + translated;
				}
			}
			// SPANISH TRANSLATOR MODIFICATION END

			msg.text = escapeText(msg.text);

			const userName = g_PlayerAssignments[Engine.GetPlayerGUID()].name;
			if (userName != g_PlayerAssignments[msg.guid].name &&
			    msg.text.toLowerCase().indexOf(splitRatingFromNick(userName).nick.toLowerCase()) != -1)
				soundNotification("nick");
		}

		// GUID for players, playerID for AIs
		const coloredUsername = msg.guid != -1 ? colorizePlayernameByGUID(msg.guid) : colorizePlayernameByID(msg.player);

		return {
			"text": sprintf(translate(this.strings[isMe ? "me" : "regular"][msg.context ? "context" : "no-context"]), {
				"message": msg.text,
				"context": msg.context ? translateWithContext("chat message context", msg.context) : "",
				"user": coloredUsername,
				"userTag": sprintf(translate("<%(user)s>"), { "user": coloredUsername })
			})
		};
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

		// We already should only be receiving messages that were meant for us. The following
		// consistency check rejects a message only if it was manipulated by the sender or if it was
		// sent before a relevant simulation change occurred.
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
