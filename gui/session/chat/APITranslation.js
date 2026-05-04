/**
 * API Translation Support for spanishmod
 * This file adds LibreTranslate API support with local caching
 * Loaded after ChatMessageFormatPlayer.js
 */

// Override the SpanishTranslator to add API support
setTimeout(function() {
    if (typeof g_SpanishTranslator === 'undefined') {
        return;
    }

    // Load custom dictionary from file
    g_SpanishTranslator.customDictionary = {};
    g_SpanishTranslator.loadCustomDictionary = function() {
        var dictPath = "moddata/spanishmod/dictionary.json";
        if (Engine.FileExists(dictPath)) {
            try {
                this.customDictionary = Engine.ReadJSONFile(dictPath);
            } catch(e) {}
        }
    };

    // Save translation to dictionary file
    g_SpanishTranslator.saveTranslation = function(text, translation) {
        this.customDictionary[text.toLowerCase()] = translation;
        var dictPath = "moddata/spanishmod/dictionary.json";
        try {
            Engine.WriteJSONFile(dictPath, this.customDictionary);
        } catch(e) {}
    };

    // Queue sentence for API translation
    g_SpanishTranslator.queueForTranslation = function(text) {
        var queuePath = "moddata/spanishmod/queue.json";
        var queue = [];
        if (Engine.FileExists(queuePath)) {
            try {
                queue = Engine.ReadJSONFile(queuePath);
            } catch(e) {
                queue = [];
            }
        }

        // Avoid duplicates
        var exists = false;
        for (var i = 0; i < queue.length; i++) {
            if (queue[i].text === text) {
                exists = true;
                break;
            }
        }

        if (!exists) {
            queue.push({"text": text, "timestamp": Date.now()});
            try {
                Engine.WriteJSONFile(queuePath, queue);
            } catch(e) {}
        }
    };

    // Enhanced translate function that checks custom dictionary first
    var originalTranslate = g_SpanishTranslator.translate.bind(g_SpanishTranslator);
    g_SpanishTranslator.translate = function(text) {
        if (!text || typeof text !== "string") return text;

        // Check custom dictionary first
        var lowerText = text.toLowerCase();
        if (this.customDictionary[lowerText]) {
            return this.customDictionary[lowerText];
        }

        // Fall back to original dictionary translation
        return originalTranslate(text);
    };

    // Enhanced isSpanish that also checks custom dictionary
    var originalIsSpanish = g_SpanishTranslator.isSpanish.bind(g_SpanishTranslator);
    g_SpanishTranslator.isSpanish = function(text) {
        if (!text || typeof text !== "string") return false;

        // Check if we have a custom translation
        var lowerText = text.toLowerCase();
        if (this.customDictionary[lowerText]) {
            return true;
        }

        // Fall back to original check
        return originalIsSpanish(text);
    };

    // Load dictionary on init
    g_SpanishTranslator.loadCustomDictionary();

    print("spanishmod: API translation support loaded");
}, 5000);
