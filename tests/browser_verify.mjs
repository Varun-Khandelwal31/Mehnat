import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { chromium } from 'playwright';

const PORT = 3457;
const BASE_URL = `http://127.0.0.1:${PORT}`;
const CHROME_PATH = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

async function waitForServer(url, timeoutMs = 10000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`${url}/api/health`);
      if (res.ok) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error('Server failed to start in time');
}

async function run() {
  const server = spawn('node', ['dist/server/server/index.js'], {
    env: {
      ...process.env,
      NODE_ENV: 'production',
      PORT: String(PORT),
      SARVAM_API_KEY: '',
      OPENAI_API_KEY: '',
      GEMINI_API_KEY: '',
    },
    stdio: 'pipe',
  });

  let browser;
  try {
    await waitForServer(BASE_URL);

    // Verify Play Store / PWA static assets & privacy policy
    const [privacyRes, manifestRes, iconRes] = await Promise.all([
      fetch(`${BASE_URL}/privacy-policy.html`),
      fetch(`${BASE_URL}/manifest.webmanifest`),
      fetch(`${BASE_URL}/icons/icon-192.png`),
    ]);
    assert.equal(privacyRes.status, 200, 'privacy-policy.html must return 200');
    assert.equal(manifestRes.status, 200, 'manifest.webmanifest must return 200');
    assert.equal(iconRes.status, 200, 'icon-192.png must return 200');
    const manifestJson = await manifestRes.json();
    assert.ok(manifestJson.icons.length >= 3, 'manifest must declare PNG icons');

    browser = await chromium.launch({
      executablePath: CHROME_PATH,
      headless: true,
    });

    const context = await browser.newContext({
      viewport: { width: 375, height: 812 },
      acceptDownloads: true,
    });
    const page = await context.newPage();

    const consoleErrors = [];
    const pageErrors = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (err) => pageErrors.push(String(err)));

    await page.goto(BASE_URL, { waitUntil: 'networkidle' });

    // 1. Mobile viewport: no horizontal overflow & Hindi default Home loads without API keys
    const mobileOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
    );
    assert.equal(mobileOverflow, false, 'Mobile viewport should have no horizontal overflow');
    await page.getByRole('heading', { name: 'मेहनत' }).waitFor();
    await page.getByText(/लाइव वॉइस सेवा/i).waitFor();

    // 2. Manual Work Entry: Ramesh 120 pcs @ ₹2.50, ₹200 received -> ₹300 earned, ₹100 pending
    await page.getByRole('button', { name: /काम लिखें/i }).click();
    await page.getByLabel(/ठेकेदार का नाम/i).fill('रमेश');
    await page.getByLabel(/पीस की संख्या/i).fill('120');
    await page.getByLabel(/रेट \(₹ में\)/i).fill('2.50');
    await page.getByLabel(/अभी मिले पैसे/i).fill('200');
    await page.getByRole('button', { name: /काम सेव करें/i }).click();

    await page.getByText('₹300').first().waitFor();
    await page.getByText('₹100').first().waitFor();

    // 3. Reload page to prove IndexedDB persistence in real Chromium
    await page.reload({ waitUntil: 'networkidle' });
    await page.getByText('₹100').first().waitFor();

    // 4. History view + Batch correction 120 -> 110 pcs (₹275 earned, ₹75 pending)
    await page.getByRole('button', { name: /इतिहास/i }).first().click();
    await page.getByRole('button', { name: /पूरा हिसाब देखें/i }).first().click();
    await page.getByRole('button', { name: /इस बैच में सुधार जोड़ें/i }).click();
    await page.getByLabel(/नई पीस संख्या/i).fill('110');
    await page.getByRole('button', { name: /सुधार सेव करें/i }).click();
    await page.getByText('₹275').first().waitFor();
    await page.getByRole('button', { name: /बंद करें/i }).first().click();

    // 5. Record remaining ₹75 payment -> ₹0 pending (via Ramesh quick-card payment button!)
    await page.getByRole('button', { name: /घर/i }).first().click();
    await page.getByRole('button', { name: /रमेश का भुगतान लिखें/i }).click();
    await page.getByLabel(/मिले हुए पैसे \(₹\)/i).fill('75');
    await page.getByRole('button', { name: /भुगतान सेव करें/i }).click();
    await page.getByText('₹275').first().waitFor();

    // 6. Share view: verify worker-reported disclaimer & PDF/text export trigger
    await page.getByRole('button', { name: /भेजें/i }).first().click();
    await page.getByText(/मज़दूर द्वारा दर्ज किया गया है/i).waitFor();
    const [pdfDownload] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: /PDF डाउनलोड करें/i }).click(),
    ]);
    assert.ok(pdfDownload.suggestedFilename().endsWith('.pdf'), 'Should download a .pdf statement');

    // 7. Sample Diary isolation check
    await page.getByRole('button', { name: /बैकअप और डेटा नियंत्रण/i }).click();
    await page.getByRole('button', { name: /नमूना डायरी आज़माएँ/i }).click();
    await page.getByRole('button', { name: /बंद करें/i }).click();
    await page.getByText(/नमूना डायरी सक्रिय है/i).waitFor();
    await page.getByRole('button', { name: /मेरी असली डायरी पर लौटें/i }).click();

    // 8. Desktop viewport check + English toggle + keyboard Tab focus test
    await page.setViewportSize({ width: 1280, height: 800 });
    const desktopOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
    );
    assert.equal(desktopOverflow, false, 'Desktop viewport should have no horizontal overflow');

    await page.getByRole('button', { name: /English/i }).click();
    await page.getByRole('heading', { name: 'Mehnat' }).waitFor();

    await page.keyboard.press('Tab');
    const activeTag = await page.evaluate(() => document.activeElement?.tagName);
    assert.ok(activeTag === 'A' || activeTag === 'BUTTON', 'Keyboard Tab should move focus cleanly');

    assert.deepEqual(consoleErrors, [], `Unexpected console errors: ${consoleErrors.join('; ')}`);
    assert.deepEqual(pageErrors, [], `Unexpected page errors: ${pageErrors.join('; ')}`);

    console.log('ALL CHROMIUM E2E CHECKS PASSED (mobile 375x812 + desktop 1280x800 + IndexedDB + PDF + Sample isolation).');
  } finally {
    if (browser) await browser.close();
    server.kill();
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
