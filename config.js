// הגדרות האפליקציה. ממלאים פעם אחת לפי המדריך (README.md).
// כל עוד firebase ריק, האפליקציה עובדת במצב ניסיון ושומרת רק במכשיר הזה.
window.NOY_CONFIG = {
  // מפתח ArcGIS לתצלום האוויר. בלי מפתח משתמשים בשרת הישן של Esri, שעובד אך מיועד לבדיקות.
  arcgisKey: "",

  // מפתח Google Maps Platform (עם Map Tiles API מופעל). כשממלאים אותו מופיע כפתור להחלפה בין Esri לגוגל.
  googleKey: "",

  // ההגדרות מ-Firebase: Project settings > Your apps > Web app > SDK setup (Config)
  firebase: {
    // apiKey: "...",
    // authDomain: "...",
    // projectId: "...",
    // appId: "..."
  },

  // מרכז המפה וזום התחלתי (נאות סמדר)
  center: [30.0475, 35.0236],
  zoom: 17
};
