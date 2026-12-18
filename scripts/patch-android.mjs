// Personalizza il progetto Android generato da `npx cap add android`.
// Env: VERSION_NAME (es. 0.1.0), VERSION_CODE (intero crescente)
import fs from 'node:fs';
import path from 'node:path';

const A = 'android/app';
const vName = (process.env.VERSION_NAME || '0.0.0').replace(/^v/, '');
const vCode = parseInt(process.env.VERSION_CODE || '1', 10);

const edit = (file, fn) => {
  const s = fs.readFileSync(file, 'utf8');
  const o = fn(s);
  if (o === s) console.warn('nessuna modifica:', file);
  fs.writeFileSync(file, o);
};

edit(`${A}/build.gradle`, s => s
  .replace(/versionCode \d+/, `versionCode ${vCode}`)
  .replace(/versionName "[^"]*"/, `versionName "${vName}"`));

edit(`${A}/src/main/AndroidManifest.xml`, s => s
  .replace('android:name=".MainActivity"', 'android:name=".MainActivity"\n            android:screenOrientation="sensorLandscape"')
  // microfono per la chat vocale di prossimità
  .replace('<uses-permission android:name="android.permission.INTERNET" />',
    '<uses-permission android:name="android.permission.INTERNET" />\n    <uses-permission android:name="android.permission.RECORD_AUDIO" />\n    <uses-permission android:name="android.permission.MODIFY_AUDIO_SETTINGS" />\n    <uses-permission android:name="android.permission.VIBRATE" />'));

edit(`${A}/src/main/res/values/styles.xml`, s => s
  .replace('<item name="windowNoTitle">true</item>', '<item name="windowNoTitle">true</item>\n        <item name="android:windowFullscreen">true</item>\n        <item name="android:windowBackground">@android:color/black</item>')
  .replace('<item name="android:background">@drawable/splash</item>', '<item name="android:background">@android:color/black</item>\n        <item name="windowSplashScreenBackground">@android:color/black</item>\n        <item name="android:windowFullscreen">true</item>'));

// schermo intero immersivo (niente barra di stato né tasti), schermo sempre acceso, anche sotto il notch
const findMain = dir => {
  for (const f of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, f.name);
    if (f.isDirectory()) { const r = findMain(p); if (r) return r; }
    else if (f.name === 'MainActivity.java') return p;
  }
  return null;
};
const mainFile = findMain(`${A}/src/main/java`);
if (mainFile) {
  const pkg = fs.readFileSync(mainFile, 'utf8').match(/package\s+([\w.]+);/)[1];
  fs.writeFileSync(mainFile, `package ${pkg};

import android.os.Build;
import android.os.Bundle;
import android.view.WindowManager;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        if (Build.VERSION.SDK_INT >= 28) {
            WindowManager.LayoutParams lp = getWindow().getAttributes();
            lp.layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
            getWindow().setAttributes(lp);
        }
        hideBars();
    }

    @Override
    public void onResume() {
        super.onResume();
        hideBars();
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) hideBars();
    }

    private void hideBars() {
        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
        WindowInsetsControllerCompat c = WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
        c.hide(WindowInsetsCompat.Type.systemBars());
        c.setSystemBarsBehavior(WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
    }
}
`);
} else console.warn('MainActivity.java non trovato');

// icone: PNG pixel art al posto delle adaptive icon di default
const res = `${A}/src/main/res`;
fs.rmSync(`${res}/mipmap-anydpi-v26`, { recursive: true, force: true });
for (const d of fs.readdirSync('assets/android')) {
  fs.mkdirSync(path.join(res, d), { recursive: true });
  for (const f of fs.readdirSync(path.join('assets/android', d)))
    fs.copyFileSync(path.join('assets/android', d, f), path.join(res, d, f));
}
console.log(`Android patchato: ${vName} (${vCode})`);
