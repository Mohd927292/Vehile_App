# Add project specific ProGuard rules here.
# By default, the flags in this file are appended to flags specified
# in /usr/local/Cellar/android-sdk/24.3.3/tools/proguard/proguard-android.txt
# You can edit the include path and order by changing the proguardFiles
# directive in build.gradle.
#
# For more details, see
#   http://developer.android.com/guide/developing/tools/proguard.html

# Add any project specific keep options here:

# Trip reports contain text and vector graphics. PDFBox's JPEG 2000 codecs are optional.
# https://github.com/TomRoush/PdfBox-Android#optional-dependencies
-dontwarn com.gemalto.jp2.JP2Decoder
-dontwarn com.gemalto.jp2.JP2Encoder

# The screen restoration factory identifies its own fragments by package name.
-keepnames class com.swmansion.rnscreens.** extends androidx.fragment.app.Fragment
