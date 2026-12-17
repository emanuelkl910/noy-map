// הגדרות האפליקציה. ממלאים פעם אחת לפי המדריך (README.md).
// כל עוד firebase ריק, האפליקציה עובדת במצב ניסיון ושומרת רק במכשיר הזה.
window.NOY_CONFIG = {
  // מפתח ArcGIS לתצלום האוויר. בלי מפתח משתמשים בשרת הישן של Esri, שעובד אך מיועד לבדיקות.
  arcgisKey: "",

  // מפתח Google Maps Platform (עם Map Tiles API מופעל). כשממלאים אותו מופיע כפתור להחלפה בין Esri לגוגל.
  googleKey: "",

  // ההגדרות מ-Firebase: Project settings > Your apps > Web app > SDK setup (Config)
  firebase: {
    apiKey: "AIzaSyC0rHGLqsAAqCeD0NsOYIsjROoERieW-0Y",
    authDomain: "noy-smadar.firebaseapp.com",
    projectId: "noy-smadar",
    storageBucket: "noy-smadar.firebasestorage.app",
    messagingSenderId: "140903418128",
    appId: "1:140903418128:web:eb5904df3372781e403d95"
  },

  // מרכז המפה וזום התחלתי (נאות סמדר)
  center: [30.0498, 35.0272],
  zoom: 17
};
