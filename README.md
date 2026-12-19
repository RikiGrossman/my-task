# היום שלי

אפליקציית אנדרואיד לבדיקת יעדים יומית ולניהול היום.

- **היום** – היעדים של היום (קלוריות, חלבון, אימון, אנגלית...) עם כן/לא או מספר, "בואי נעבור" לשאלון בוקר שאלה אחר שאלה, משימות לפי תאריך (אפשר לדפדף לימים אחרים ולהוסיף להם), וכפתור ירוק "עשיתי" שמסמן דבר שכבר בוצע.
- **הישגים** – תצוגת שבוע: באילו יעדים עמדת, רצפים, ורשימת מה שעשית.
- **יעדים** – הגדרת יעדים: כן/לא או מספר (לפחות/לכל היותר), כל יום / ימים מסוימים / N פעמים בשבוע, ותזכורת בוקר.

- `www/index.html` – כל הממשק (קובץ אחד).
- `android/` – מעטפת Capacitor + הווידג'טים וגשר הנתונים של המשימות.
- `.github/workflows/android.yml` – בונה APK בכל עדכון, ומפרסם אותו ב־Releases.

להתקנה: Releases -> latest -> `MyTasks.apk`.

## חשבון וסנכרון בענן

כפתור "חשבון" בראש המסך: יוצרים חשבון (אימייל + סיסמה), והיעדים, המשימות והיומן נשמרים בענן. אחרי התקנה מחדש או מכשיר אחר, מתחברים וכל הנתונים חוזרים. הנתונים נשמרים גם במכשיר, כך שהאפליקציה עובדת גם בלי אינטרנט ומסתנכרנת כשיש חיבור.

הגדרה חד־פעמית (Firebase, חינמי):
1. ב־[console.firebase.google.com](https://console.firebase.google.com) יוצרים פרויקט.
2. Build -> Authentication -> Get started -> מפעילים **Email/Password**.
3. Build -> Firestore Database -> Create database. בלשונית Rules מדביקים:
   ```
   rules_version = '2';
   service cloud.firestore {
     match /databases/{db}/documents {
       match /users/{uid} {
         allow read, write: if request.auth != null && request.auth.uid == uid;
       }
     }
   }
   ```
4. Project settings -> General -> Your apps -> מוסיפים אפליקציית Web, ומעתיקים `apiKey` ו־`projectId`.
5. ב־`www/index.html` ממלאים אותם בשורה `const FIREBASE = { apiKey: '', projectId: '' };`.

### כניסה עם Google

בנוסף לאימייל וסיסמה יש כפתור "המשך עם Google" בחלון החשבון. Google לא מאפשרת כניסה בתוך ה-WebView, ולכן זה עובד דרך בורר החשבונות של אנדרואיד (`GoogleSignInPlugin.java`, Credential Manager), ו-Firebase מקבל את ה-ID token (`accounts:signInWithIdp`). מחיקת חשבון של מי שנכנסת עם Google מאשרת בכניסה מחדש עם Google, לא בסיסמה.

הגדרות חד-פעמיות (לא בקוד), באותו פרויקט Firebase (`sport-cfddd`, אותו אחד של אפליקציית האימונים):
1. Firebase ← Authentication ← Sign-in method ← Add new provider ← **Google** ← Enable ← Save (אם כבר הופעל בשביל אפליקציית האימונים, אין צורך לעשות שוב).
2. באותו מסך, תחת **Web SDK configuration**, מעתיקים את **Web client ID** ומדביקים אותו ב-`www/index.html` בשורה `const GOOGLE_WEB_CLIENT_ID = '';`. בלי זה הכפתור מוסתר.
3. Project settings ← Your apps ← **Add app** ← Android, ומוסיפים SHA-1:
   - גרסת ה-APK מ-GitHub: Package name `com.mytasks.app`, SHA-1 `84:FF:70:1C:80:C8:3E:19:92:A6:43:30:65:7C:79:F2:EA:A8:44:87` (המפתח הקבוע `mytasks-debug.keystore`).
   - גרסת Google Play: Package name `com.mytasks.app.play`, ו-SHA-1 של **App signing key** מ-Play Console ← Test and release ← App signing (גם ה-SHA-1 של Upload key, אם רוצים לבדוק בנייה חתומה בו).
   אפשר לדלג על הורדת `google-services.json`. השלב הזה יוצר ב-Google Cloud את לקוחות ה-OAuth של אנדרואיד, שבלעדיהם הבורר מחזיר שגיאה.
