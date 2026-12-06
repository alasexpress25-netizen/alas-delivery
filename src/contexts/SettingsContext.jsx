import React, { createContext, useContext, useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { translations } from '@/lib/translations';
import { useAuth } from '@/contexts/SupabaseAuthContext';

const SettingsContext = createContext();

export const SettingsProvider = ({ children }) => {
  const { restaurant } = useAuth();
  const [currentRole, setCurrentRole] = useState('global');
  
  // Helper function to detect system/browser language
  const getSystemLanguage = () => {
    try {
        const browserLang = navigator.language || navigator.userLanguage || 'en';
        // Check for Spanish
        if (browserLang.toLowerCase().startsWith('es')) return 'es';
        // Check for Portuguese
        if (browserLang.toLowerCase().startsWith('pt')) return 'pt';
        // Default to English for everything else
        return 'en';
    } catch (e) {
        return 'en';
    }
  };

  // Initialize lang state: Prioritize storage, fallback to system detection
  const [lang, setLangState] = useState(() => {
      // 1. Try global storage first (since currentRole is initially 'global')
      const storedGlobal = localStorage.getItem('app_lang_global');
      if (storedGlobal) return storedGlobal;
      
      // 2. If no storage, detect system language
      return getSystemLanguage();
  });

  // Load language when role changes or on mount
  useEffect(() => {
      // 1. Check specific role storage preference
      const storedRoleLang = localStorage.getItem(`app_lang_${currentRole}`);
      if (storedRoleLang) {
          setLangState(storedRoleLang);
      } else {
          // 2. Fallback to global setting
          const globalLang = localStorage.getItem('app_lang_global');
          if (globalLang) {
              setLangState(globalLang);
          } else {
              // 3. If absolutely no saved data (fresh visit), use detected system language
              setLangState(getSystemLanguage());
          }
      }
  }, [currentRole]);

  // Custom setter that persists to both the specific role key AND global
  const setLang = (newLang) => {
      setLangState(newLang);
      localStorage.setItem(`app_lang_${currentRole}`, newLang);
      localStorage.setItem('app_lang_global', newLang); // Always update global
  };

  // Switch context scope (called by components on mount)
  const setScope = (role) => {
      if (role !== currentRole) {
          setCurrentRole(role);
      }
  };

  // Estable mientras no cambie el idioma (ver nota en los hooks use*T de src/lib).
  const t = useCallback((key) => {
    const dict = translations[lang] || translations['es'];
    return dict[key] || key;
  }, [lang]);

  const getTimezone = () => {
      return restaurant?.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone;
  };

  const formatTime = (dateString) => {
    if (!dateString) return '';
    try {
        const date = new Date(dateString);
        return new Intl.DateTimeFormat(lang === 'en' ? 'en-US' : lang === 'pt' ? 'pt-BR' : 'es-AR', {
            hour: '2-digit',
            minute: '2-digit',
            timeZone: getTimezone()
        }).format(date);
    } catch (e) {
        return new Date(dateString).toLocaleTimeString();
    }
  };
  
  const formatDate = (dateString) => {
    if (!dateString) return '';
    try {
        const date = new Date(dateString);
        return new Intl.DateTimeFormat(lang === 'en' ? 'en-US' : lang === 'pt' ? 'pt-BR' : 'es-AR', {
            year: 'numeric',
            month: 'long',
            day: 'numeric',
            timeZone: getTimezone()
        }).format(date);
    } catch (e) {
        return new Date(dateString).toLocaleDateString();
    }
  };

  /**
   * Returns the start of the "business day" as an ISO string (UTC).
   * The business day starts at cutoffHour (default 6 = 6:00 AM)
   * in the restaurant's timezone.
   *
   * If the current local hour is BEFORE cutoffHour, we consider
   * that we're still in YESTERDAY's business day.
   *
   * @param {number} cutoffHour - Hour of cutoff (default: 6)
   * @returns {string} ISO 8601 timestamp of the business day start
   */
  const getBusinessDayStart = (cutoffHour = 6) => {
    const tz = getTimezone();
    const now = new Date();

    // Get current local hour in the restaurant's timezone
    const hourFormatter = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      hour: '2-digit',
      hour12: false
    });
    const currentLocalHour = parseInt(hourFormatter.format(now), 10);

    // Get local date in the restaurant's timezone
    const dateFormatter = new Intl.DateTimeFormat('en-CA', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      timeZone: tz
    });
    const todayStr = dateFormatter.format(now); // YYYY-MM-DD
    const [year, month, day] = todayStr.split('-').map(Number);

    // Calculate UTC offset of the timezone
    const tempDate = new Date(Date.UTC(year, month - 1, day, 12, 0, 0));
    const fullFormatter = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      hour: '2-digit',
      hour12: false
    });
    const localHour = parseInt(fullFormatter.format(tempDate), 10);
    const utcHour = tempDate.getUTCHours();
    let offsetHours = localHour - utcHour;
    if (offsetHours > 12) offsetHours -= 24;
    if (offsetHours < -12) offsetHours += 24;

    // If before cutoff hour, go back one day
    let startYear = year, startMonth = month, startDay = day;
    if (currentLocalHour < cutoffHour) {
      const yesterday = new Date(Date.UTC(year, month - 1, day - 1, 12, 0, 0));
      startYear = yesterday.getUTCFullYear();
      startMonth = yesterday.getUTCMonth() + 1;
      startDay = yesterday.getUTCDate();
    }

    // Business day start: cutoffHour:00:00 in the restaurant's timezone
    const startUTC = new Date(Date.UTC(
      startYear, startMonth - 1, startDay,
      cutoffHour - offsetHours, 0, 0
    ));
    return startUTC.toISOString();
  };

  // Get current date in YYYY-MM-DD format respecting the configured timezone
  const getCurrentDateLocal = () => {
    const tz = getTimezone();
    const now = new Date();
    const formatter = new Intl.DateTimeFormat('en-CA', { 
      year: 'numeric', 
      month: '2-digit', 
      day: '2-digit',
      timeZone: tz 
    });
    return formatter.format(now); // Returns YYYY-MM-DD
  };

  // Get date range (start/end) for a specific date in the configured timezone
  // Returns ISO strings for querying database
  const getDateRangeForDay = (dateString) => {
    const tz = getTimezone();
    // Parse the date parts from the input string (YYYY-MM-DD)
    const [year, month, day] = dateString.split('-').map(Number);
    
    // Create formatters to help us get the offset
    const formatter = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false
    });
    
    // Create start of day in the target timezone
    // We'll use a trick: format a date close to our target time and calculate offset
    const tempDate = new Date(Date.UTC(year, month - 1, day, 12, 0, 0));
    const parts = formatter.formatToParts(tempDate);
    
    const getPart = (type) => parts.find(p => p.type === type)?.value;
    const localHour = parseInt(getPart('hour'), 10);
    const utcHour = tempDate.getUTCHours();
    let offsetHours = localHour - utcHour;
    
    // Handle day boundary issues
    if (offsetHours > 12) offsetHours -= 24;
    if (offsetHours < -12) offsetHours += 24;
    
    // Start of day: 00:00:00 in the target timezone
    const startUTC = new Date(Date.UTC(year, month - 1, day, 0 - offsetHours, 0, 0));
    // End of day: 23:59:59.999 in the target timezone  
    const endUTC = new Date(Date.UTC(year, month - 1, day, 23 - offsetHours, 59, 59, 999));
    
    return {
      start: startUTC.toISOString(),
      end: endUTC.toISOString()
    };
  };

  // Format date as short (DD/MM/YYYY or MM/DD/YYYY based on lang) 
  const formatDateShort = (dateString) => {
    if (!dateString) return '';
    try {
      const date = new Date(dateString);
      return new Intl.DateTimeFormat(lang === 'en' ? 'en-US' : lang === 'pt' ? 'pt-BR' : 'es-AR', {
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        timeZone: getTimezone()
      }).format(date);
    } catch (e) {
      return dateString;
    }
  };

  // Format date and time together
  const formatDateTime = (dateString) => {
    if (!dateString) return '';
    try {
      const date = new Date(dateString);
      return new Intl.DateTimeFormat(lang === 'en' ? 'en-US' : lang === 'pt' ? 'pt-BR' : 'es-AR', {
        year: 'numeric',
        month: '2-digit', 
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        timeZone: getTimezone()
      }).format(date);
    } catch (e) {
      return dateString;
    }
  };

  // Convert ISO date to datetime-local input format (YYYY-MM-DDTHH:mm) in restaurant timezone
  const toInputDateTime = (isoString) => {
    if (!isoString) return '';
    try {
      const date = new Date(isoString);
      const tz = getTimezone();
      
      // Get the date parts in the target timezone
      const formatter = new Intl.DateTimeFormat('en-CA', {
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
        timeZone: tz
      });
      
      const parts = formatter.formatToParts(date);
      const getPart = (type) => parts.find(p => p.type === type)?.value || '';
      
      const year = getPart('year');
      const month = getPart('month');
      const day = getPart('day');
      const hour = getPart('hour');
      const minute = getPart('minute');
      
      return `${year}-${month}-${day}T${hour}:${minute}`;
    } catch (e) {
      return '';
    }
  };

  // Convert datetime-local input value to ISO string (UTC)
  const fromInputDateTime = (inputValue) => {
    if (!inputValue) return new Date().toISOString();
    try {
      const date = new Date(inputValue);
      return date.toISOString();
    } catch (e) {
      return new Date().toISOString();
    }
  };

  // Funciones con identidad ESTABLE: usan siempre la última versión (vía ref), pero su referencia no cambia
  // entre renders. Si cambiaran, cualquier useCallback/useEffect que las tenga como dependencia
  // (p. ej. Cocina con getBusinessDayStart) se volvería a ejecutar en cada render y recargaría datos en bucle.
  const latest = useRef({});
  latest.current = { setLang, setScope, formatTime, formatDate, formatDateShort, formatDateTime, getCurrentDateLocal, getDateRangeForDay, getBusinessDayStart, toInputDateTime, fromInputDateTime };
  const stable = useMemo(() => {
    const names = ['setLang', 'setScope', 'formatTime', 'formatDate', 'formatDateShort', 'formatDateTime', 'getCurrentDateLocal', 'getDateRangeForDay', 'getBusinessDayStart', 'toInputDateTime', 'fromInputDateTime'];
    const o = {};
    names.forEach((n) => { o[n] = (...args) => latest.current[n](...args); });
    return o;
  }, []);

  const timezone = getTimezone();
  const value = useMemo(() => ({ lang, t, timezone, currentRole, ...stable }), [lang, t, timezone, currentRole, stable]);

  return (
    <SettingsContext.Provider value={value}>
      {children}
    </SettingsContext.Provider>
  );
};

export const useSettings = () => {
  const context = useContext(SettingsContext);
  if (context === undefined) {
    throw new Error('useSettings must be used within a SettingsProvider');
  }
  return context;
};