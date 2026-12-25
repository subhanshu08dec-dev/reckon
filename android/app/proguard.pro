-keepclassmembers class app.reckon.** { @android.webkit.JavascriptInterface <methods>; }
# The PDF library. It looks for an optional JPEG 2000 decoder that is not there, and makes these by name.
-dontwarn com.gemalto.jp2.**
-dontwarn org.bouncycastle.**
-dontwarn javax.naming.**
-keep,allowobfuscation class * extends com.tom_roush.pdfbox.pdmodel.encryption.SecurityHandler { public <init>(...); }
-keep class com.tom_roush.pdfbox.pdmodel.documentinterchange.** { *; }
-keep class com.tom_roush.pdfbox.contentstream.operator.** { public <init>(); }
