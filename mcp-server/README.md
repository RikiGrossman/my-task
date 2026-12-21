# שרת MCP מרוחק ל"היום שלי"

Cloud Function של Firebase (דור 2, Node 22) שמאפשר ל-Claude לעבוד עם היעדים והמשימות של האפליקציה, כ-custom connector.

- **פרוטוקול:** MCP Streamable HTTP (ללא סשנים, תשובות JSON).
- **אימות:** OAuth 2.1 עם PKCE ורישום דינמי של לקוחות. נכנסים עם אותו חשבון של האפליקציה (אימייל וסיסמה, או Google).
- **הרשאות:** טוקן הגישה הוא ה-ID token של Firebase של המשתמשת. כל קריאה ל-Firestore רצה איתו (בלי Admin SDK), ולכן ה-Security Rules חלים בדיוק כמו באפליקציה. לא נוגעים בכללים הקיימים.
- **נתונים:** המסמך `users/{uid}` (השדות `tasks`, `goals`, `updated`), באותו פורמט שהאפליקציה כותבת. נכתבים רק השדות ששונו, עם בדיקת קונפליקט (`updateTime`) ונסיון חוזר.
- **בלי מצב בשרת:** מזהה הלקוח, קוד האימות ו-refresh token הם אובייקטים מוצפנים (AES-GCM) עם סוד הפונקציה.

## הכלים

| כלי | מה הוא עושה |
|---|---|
| `get_day` | סקירת יום: יעדים עם סטטוס, משימות, ובהיום גם משימות שנשארו ובלי תאריך |
| `list_tasks`, `add_task`, `update_task`, `complete_task`, `set_subtask_done` | משימות: הצגה, הוספה, עדכון, סימון כבוצע |
| `list_goals`, `add_goal`, `update_goal`, `set_goal_answer`, `get_week_summary` | יעדים: הצגה, יצירה, עדכון, רישום תוצאה יומית, סיכום שבועי |
| `delete_task`, `delete_goal`, `clear_goal_answer` | מחיקות. בלי `confirm=true` לא נמחק כלום |

## פריסה (פעם אחת)

דרישות: הפרויקט `sport-cfddd` בתוכנית **Blaze** (Cloud Functions ו-Secret Manager דורשים אותה), ו-`firebase-tools`.

```bash
npm i -g firebase-tools
firebase login

# סוד להצפנת הטוקנים (פעם אחת, לא נשמר בקוד)
openssl rand -base64 32 | firebase functions:secrets:set MCP_OAUTH_SECRET --data-file -

(cd mcp-server && npm install)
firebase deploy --only functions:mcp
```

בסוף הפריסה מודפסת כתובת כמו `https://mcp-xxxxxxxx-uc.a.run.app`.
**כתובת ה-connector היא הכתובת הזו + `/mcp`.**

### חיבור ל-Claude

Settings ← Connectors ← Add custom connector ← מדביקים את הכתובת. נפתח חלון התחברות עם חשבון האפליקציה.

### כניסה עם Google (אופציונלי)

אם נכנסים באפליקציה עם Google: ב-Google Cloud Console ← APIs & Services ← Credentials ← ה-Web client של הפרויקט ← **Authorized JavaScript origins**, מוסיפים את `https://mcp-xxxxxxxx-uc.a.run.app`. בלי זה כפתור Google בחלון ההתחברות לא יעבוד (אימייל וסיסמה עובדים תמיד).

## בדיקות

```bash
cd mcp-server && npm install && npm test
```

הבדיקות מריצות את כל המסלול (רישום, התחברות, PKCE, טוקנים, כל הכלים, קונפליקטים, חסימת מחיקה בלי אישור) מול Firebase מדומה, עם כלל "משתמשת רואה רק את המסמך שלה".

## הערות

- זמנים: השרת מחשב ימים לפי `Asia/Jerusalem` (`src/config.js`), כמו הטלפון.
- האפליקציה מסנכרנת "הגרסה האחרונה מנצחת". שינוי מהשרת מופיע באפליקציה בפעם הבאה שהיא נפתחת או מסנכרנת. אם באותו רגע יש באפליקציה שינוי שעוד לא עלה לענן, הוא ידרוס את שינוי השרת.
- שינוי במבנה הנתונים של האפליקציה (`www/index.html`) מחייב עדכון מקביל ב-`src/data.js`.
