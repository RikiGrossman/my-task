# פרסום "היום שלי" ב-Google Play

| קובץ | מה יש בו |
|---|---|
| [SIGNING.md](SIGNING.md) | מפתח ההעלאה וחתימת ה-AAB |
| [LISTING.md](LISTING.md) | טקסטים לדף החנות והגרפיקה |
| [DATA_SAFETY.md](DATA_SAFETY.md) | תשובות ל-Data safety ולשאר טפסי App content |
| [GENDER.md](GENDER.md) | הצעה לפנייה שמתאימה לקהל כללי |

## 1. להעלות את דף הפרטיות (GitHub Pages)

1. נכנסים אל https://github.com/RikiGrossman/my-task/settings/pages
2. תחת **Build and deployment** ← **Source** בוחרים **Deploy from a branch**.
3. תחת **Branch** בוחרים `main`, בתיקייה `/docs`, ולוחצים **Save**.
4. אחרי דקה-שתיים בודקים: https://rikigrossman.github.io/my-task/privacy.html

אפשר לעשות את זה כבר עכשיו. עד המיזוג ל-`main` יופיע הנוסח הקודם (14 בדצמבר),
ואחרי המיזוג הדף מתעדכן לבד לנוסח החדש.

## 2. סדר הפעולות ב-Play Console

1. למזג את הענף ל-`main` (אחרי שבדקת את ה-APK).
2. לחתום על ה-AAB ([SIGNING.md](SIGNING.md)) ולהעלות ל-Internal testing.
3. להוסיף ב-Firebase את ה-SHA-1 של **App signing key** לחבילה `com.mytasks.app.play`
   (Play Console ← Test and release ← App signing). בלי זה "המשך עם Google" לא יעבוד בגרסת החנות.
4. למלא את דף החנות ([LISTING.md](LISTING.md)) ואת App content ([DATA_SAFETY.md](DATA_SAFETY.md)).
5. **חשבון מפתח אישי שנפתח אחרי 13.11.2023:** לפני פרסום ציבורי צריך Closed testing עם
   לפחות 12 בודקים שנשארים רשומים 14 ימים ברצף, ורק אז מבקשים גישה ל-Production
   ([העמוד של Google](https://support.google.com/googleplay/android-developer/answer/14151465)).
6. להגיש ל-Production.

שימו לב: שם החבילה `com.mytasks.app.play` קבוע לתמיד אחרי ההעלאה הראשונה.
