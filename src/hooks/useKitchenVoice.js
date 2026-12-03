import { useState, useEffect, useRef, useCallback } from 'react';

const STORAGE_KEY = 'kitchen_voice_enabled';

/**
 * Hook reutilizable para Text-to-Speech en la cocina.
 * Usa la Web Speech API nativa del navegador.
 */
export function useKitchenVoice() {
  const [voiceEnabled, setVoiceEnabled] = useState(() => {
    try {
      return localStorage.getItem(STORAGE_KEY) === 'true';
    } catch {
      return false;
    }
  });

  const synthRef = useRef(null);
  const voiceRef = useRef(null);

  // Inicializar SpeechSynthesis y seleccionar voz en español
  useEffect(() => {
    if (typeof window === 'undefined' || !window.speechSynthesis) return;

    synthRef.current = window.speechSynthesis;

    const pickVoice = () => {
      const voices = synthRef.current.getVoices();
      if (!voices.length) return;

      // Prioridad: es-AR > es-* > en-* > primera disponible
      voiceRef.current =
        voices.find(v => v.lang === 'es-AR') ||
        voices.find(v => v.lang.startsWith('es')) ||
        voices.find(v => v.lang.startsWith('en')) ||
        voices[0];
    };

    pickVoice();

    // En algunos navegadores las voces se cargan de forma asíncrona
    synthRef.current.addEventListener('voiceschanged', pickVoice);

    return () => {
      synthRef.current?.removeEventListener('voiceschanged', pickVoice);
    };
  }, []);

  // Persistir estado en localStorage
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, String(voiceEnabled));
    } catch { /* ignore */ }
  }, [voiceEnabled]);

  const toggleVoice = useCallback(() => {
    setVoiceEnabled(prev => !prev);
  }, []);

  /**
   * Función base de TTS. Cancela audio anterior antes de hablar.
   */
  const speak = useCallback((text, options = {}) => {
    if (!voiceEnabled || !synthRef.current) return;

    // Cancelar cualquier audio en curso
    synthRef.current.cancel();

    const utterance = new SpeechSynthesisUtterance(text);
    utterance.voice = voiceRef.current;
    utterance.lang = voiceRef.current?.lang || 'es-AR';
    utterance.rate = options.rate ?? 0.9;
    utterance.pitch = options.pitch ?? 1;
    utterance.volume = options.volume ?? 1;

    synthRef.current.speak(utterance);
  }, [voiceEnabled]);

  /**
   * Cancela cualquier audio en curso.
   */
  const stopSpeaking = useCallback(() => {
    synthRef.current?.cancel();
  }, []);

  /**
   * Anuncia la llegada de una nueva comanda.
   */
  const announceNewOrder = useCallback((orderNumber) => {
    if (!voiceEnabled) return;
    const text = `¡Atención cocina! Hay una nueva comanda. Pedido número ${orderNumber}.`;
    speak(text, { rate: 0.9, pitch: 1.1 });
  }, [voiceEnabled, speak]);

  /**
   * Dicta el contenido de una comanda al empezar a preparar.
   * @param {string} orderNumber
   * @param {Array} items - Array de { qty, name }
   * @param {Object} orderInfo - { isDelivery, isTakeaway, customerName }
   */
  const dictateOrder = useCallback((orderNumber, items, orderInfo = {}) => {
    if (!voiceEnabled) return;

    const { isDelivery, isTakeaway, customerName } = orderInfo;

    let tipoComanda = 'mesa';
    if (isDelivery) tipoComanda = 'delivery';
    if (isTakeaway) tipoComanda = 'retiro';

    const itemsText = items
      .map(item => `${item.qty} ${item.name}`)
      .join(', ');

    let text = `Preparando comanda ${tipoComanda}, pedido número ${orderNumber}.`;
    if (customerName) {
      text += ` Cliente: ${customerName}.`;
    }
    text += ` Los items son: ${itemsText}. ¡Manos a la obra!`;

    speak(text, { rate: 0.85, pitch: 1 });
  }, [voiceEnabled, speak]);

  return {
    voiceEnabled,
    toggleVoice,
    announceNewOrder,
    dictateOrder,
    speak,
    stopSpeaking,
  };
}
