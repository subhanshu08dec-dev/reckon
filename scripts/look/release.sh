# The build people get is shrunk. This checks that it starts, shows the native bar and changes tabs.
set -e
adb uninstall app.reckon; adb install -r android/app/build/outputs/apk/release/app-release.apk; adb logcat -c
adb shell am start -W -n app.reckon/.MainActivity; sleep 14
size=$(adb shell wm size | grep -oE '[0-9]+x[0-9]+' | tail -1); w=${size%x*}; h=${size#*x}
adb exec-out screencap -p > shots/release-1.png
adb shell input tap $((w * 68 / 100)) $((h - 190)); sleep 7; adb exec-out screencap -p > shots/release-2.png
adb shell input tap $((w * 86 / 100)) $((h - 190)); sleep 7; adb exec-out screencap -p > shots/release-3.png
sleep 20; adb exec-out screencap -p > shots/release-4.png
echo "LOG RELEASE $(adb logcat -d | grep -cE 'FATAL|E AndroidRuntime|W Reckon' || true) errors"
