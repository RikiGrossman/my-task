# App content: תשובות לטפסים

מבוסס על הקוד ועל ה-Manifest של גרסת ה-play (אין הרשאת מזהה פרסום, אין אנליטיקה).

## Data safety

| שאלה | תשובה |
|---|---|
| Does your app collect or share any of the required user data types? | **Yes** |
| Is all of the user data encrypted in transit? | **Yes** |
| Account creation methods | **Username and password**, **OAuth** |
| Delete account URL | `https://rikigrossman.github.io/my-task/privacy.html#delete` |
| Can users request that some data is deleted without deleting the account? | **No** (אין קישור נפרד; משימות ויעדים נמחקים בתוך האפליקציה) |

### סוגי מידע לסמן

לכל אחד: **Collected: Yes · Shared: No · Processed ephemerally: No · Optional (users can choose)**

| קטגוריה | סוג | מטרה |
|---|---|---|
| Personal info | Email address | App functionality, Account management |
| Personal info | Name (בכניסה עם Google) | App functionality, Account management |
| Personal info | User IDs | App functionality, Account management |
| App activity | Other user-generated content (משימות, הערות, יעדים) | App functionality |
| Health and fitness | Health info (יעדי תזונה, כמו קלוריות וחלבון) | App functionality |
| Health and fitness | Fitness info (אימונים) | App functionality |

- Google (Firebase) היא ספקית שירות שמעבדת בשמנו, ולכן זה לא נחשב Shared.
- **Audio:** לא לסמן. הזיהוי נעשה בשירות הדיבור של המכשיר, והאפליקציה לא אוספת הקלטות.

## שאר הטפסים

| טופס | תשובה |
|---|---|
| Privacy policy | https://rikigrossman.github.io/my-task/privacy.html |
| Ads | No |
| Advertising ID | No |
| App access | All functionality is available without special access |
| Content rating | קטגוריה Utility / Productivity; ‏**No** לכל שאלות התוכן. "Users can interact or share content": No |
| Target audience | 13-15, 16-17, 18+ (המדיניות אומרת שלא מיועדת מתחת ל-13) |
| Health apps | **Activity and fitness** ו-**Nutrition and weight management** |
| Government / Financial / News | No |

טופס Health apps חובה לכל אפליקציה. אם Play Console דורש בגלל הבחירה הזו חשבון ארגון,
עוצרים ובודקים לפני שממשיכים: לפי מה שמצאתי הדרישה לארגון חלה על אפליקציות רפואיות
ומחקר, לא על כושר ותזונה, אבל לא אימתתי את זה ברשימה הרשמית המלאה.
