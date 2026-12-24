# Does the app icon follow the date, does it stay on the home screen, and is a running app left alone?
A="adb shell"; adb root >/dev/null; sleep 4; adb wait-for-device; $A settings put global auto_time 0; $A settings put global auto_time_zone 0; $A service call alarm 3 s16 Asia/Kolkata >/dev/null; $A cmd alarm set-timezone Asia/Kolkata >/dev/null 2>&1; echo "LOG LIVING zone $($A getprop persist.sys.timezone)"
at() { $A date "$1" >/dev/null; $A am broadcast -a android.intent.action.TIME_SET -n app.reckon/.Reminders >/dev/null 2>&1; sleep 7; }
now() { $A cmd package query-activities --brief -a android.intent.action.MAIN -c android.intent.category.LAUNCHER app.reckon 2>/dev/null | grep -o 'app.reckon/[A-Za-z_.]*' | tr '\n' ' '; }
spot() { $A uiautomator dump /sdcard/u.xml >/dev/null 2>&1; $A cat /sdcard/u.xml | tr '>' '\n' | grep 'text="Reckon"' | grep -oE 'bounds="[^"]*"' | head -1 | grep -oE '[0-9]+' | tr '\n' ' '; }
$A input keyevent HOME; sleep 6
at 060911002027.00; echo "LOG LIVING 9 June 11:00 $(now)"
$A input swipe 540 1800 540 300 300; sleep 5; b=($(spot)); echo "LOG LIVING drawer ${b[*]}"; adb exec-out screencap -p > shots/icon-drawer.png
if [ ${#b[@]} -ge 4 ]; then $A input draganddrop $(((b[0]+b[2])/2)) $(((b[1]+b[3])/2)) 540 900 2500; sleep 5; fi
$A input keyevent HOME; sleep 4; adb exec-out screencap -p > shots/icon-1morning.png; b=($(spot)); echo "LOG LIVING on home ${b[*]}"
at 060915002027.00; echo "LOG LIVING 15:00 $(now)"; adb exec-out screencap -p > shots/icon-2afternoon.png
at 060921002027.00; echo "LOG LIVING 21:00 $(now)"; adb exec-out screencap -p > shots/icon-3night.png
at 102910002027.00; echo "LOG LIVING Diwali $(now)"; adb exec-out screencap -p > shots/icon-4diwali.png; b=($(spot)); echo "LOG LIVING still on home ${b[*]}"
if [ ${#b[@]} -ge 4 ]; then $A input tap $(((b[0]+b[2])/2)) $(((b[1]+b[3])/2)); else $A am start -n app.reckon/.Main; fi; sleep 14; adb exec-out screencap -p > shots/icon-5open.png; echo "LOG LIVING opened: $($A dumpsys activity activities | grep -m1 -oE 'topResumedActivity.*' | cut -c1-90)"
at 122510002027.00; echo "LOG LIVING while open $(now) front: $($A dumpsys activity activities | grep -m1 -oE 'topResumedActivity.*' | cut -c1-90)"
$A input keyevent HOME; sleep 8; echo "LOG LIVING after leaving $(now)"; adb exec-out screencap -p > shots/icon-6christmas.png
adb logcat -d | grep -E "FATAL|E AndroidRuntime|W Reckon" | cut -c1-200 | sed "s,^,LOG LIVING ," | head -30; echo "LOG LIVING errors done"
