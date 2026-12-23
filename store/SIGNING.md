# חתימה במפתח העלאה

המפתח **לא נכנס לריפו** (הריפו ציבורי). Google מחזיקה את מפתח החתימה של האפליקציה
(Play App Signing), ואנחנו חותמים רק במפתח העלאה.

**אם כבר העלית את האפליקציה ל-Play פעם אחת (למשל ל-Internal testing), משתמשים באותו
מפתח ולא יוצרים חדש.**

## יצירת מפתח (פעם אחת, במחשב שלך, עם Java)

```
keytool -genkeypair -v -keystore myday-upload.jks -alias upload -keyalg RSA -keysize 2048 -validity 10000
```

שומרים את הקובץ ואת הסיסמה בשני מקומות בטוחים (למשל מנהל סיסמאות וכונן פרטי).
מפתח העלאה שאבד אפשר לאפס דרך Play Console, אבל זה לוקח זמן.

## דרך א: לחתום ידנית (אפשר כבר היום)

מורידים את `MyTasks-play-unsigned.aab` מה-Release בשם `play-latest`, ומריצים:

```
jarsigner -keystore myday-upload.jks -signedjar MyTasks-play.aab MyTasks-play-unsigned.aab upload
```

## דרך ב: ש-GitHub יחתום לבד (אחרי מיזוג הענף)

ב-https://github.com/RikiGrossman/my-task/settings/secrets/actions לוחצים
**New repository secret** ארבע פעמים:

| שם | ערך |
|---|---|
| `PLAY_UPLOAD_KEYSTORE_BASE64` | הקובץ בקידוד base64 (ראו למטה) |
| `PLAY_UPLOAD_STORE_PASSWORD` | סיסמת הקובץ |
| `PLAY_UPLOAD_KEY_ALIAS` | `upload` |
| `PLAY_UPLOAD_KEY_PASSWORD` | סיסמת המפתח (לרוב זהה לסיסמת הקובץ) |

קידוד base64:
- Windows (PowerShell): `[Convert]::ToBase64String([IO.File]::ReadAllBytes("$pwd\myday-upload.jks")) | Set-Clipboard`
- Mac: `base64 -i myday-upload.jks | pbcopy`
- Linux: `base64 -w0 myday-upload.jks`

אחר כך: Actions ← **Play bundle** ← **Run workflow** על `main`. ה-Release `play-latest`
יכיל את `MyTasks-play.aab` חתום. כל מי שיש לו הרשאת כתיבה לריפו יכול להשתמש בסודות
האלה, כדאי לבדוק מי ברשימת ה-Collaborators.

## בנייה מקומית

ב-`~/.gradle/gradle.properties` (מחוץ לריפו):

```
PLAY_UPLOAD_STORE_FILE=/path/to/myday-upload.jks
PLAY_UPLOAD_STORE_PASSWORD=...
PLAY_UPLOAD_KEY_ALIAS=upload
PLAY_UPLOAD_KEY_PASSWORD=...
```

ואז: `npm ci && npx cap sync android && cd android && VERSION_CODE=<מספר גדול מהקודם> ./gradlew bundlePlayRelease`
