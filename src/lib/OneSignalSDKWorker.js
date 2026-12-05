// Service worker de OneSignal. Vive en su propio alcance (/push/onesignal/) para no pisar el sw.js de la app (alcance "/").
importScripts("https://cdn.onesignal.com/sdks/web/v16/OneSignalSDK.sw.js");
