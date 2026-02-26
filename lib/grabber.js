const MAX_PAGES = 200; // safety limit

class Grabber {
  constructor(page, { url, email, password, onProgress }) {
    this.page = page;
    this.url = url;
    this.email = email || '';
    this.password = password || '';
    this.onProgress = onProgress || (() => {});
  }

  async grab() {
    this.onProgress({ message: 'Loading page...', percent: 2 });
    await this.page.goto(this.url, { waitUntil: 'networkidle2', timeout: 60000 });

    // Handle auth if credentials provided
    await this._authenticate();

    // Wait for the viewer to fully load
    await this._wait(3000);

    // Click center of page to establish focus for keyboard events
    const vp = this.page.viewport();
    await this.page.mouse.click(vp.width / 2, vp.height / 2);
    await this._wait(500);

    this.onProgress({ message: 'Capturing slides...', percent: 5 });

    // Capture loop: screenshot → ArrowRight → compare → repeat
    const screenshots = [];
    let lastBuffer = null;
    let staleCount = 0;

    for (let i = 0; i < MAX_PAGES; i++) {
      // Wait for any images/content to load
      await this._waitForImages();
      await this._wait(600);

      // Take a full viewport screenshot
      const buffer = await this.page.screenshot({ type: 'png' });

      // Compare with previous screenshot
      if (lastBuffer && Buffer.from(buffer).equals(Buffer.from(lastBuffer))) {
        // Same as last page — we might be done, but try one more time
        // (some viewers have transition animations)
        staleCount++;
        if (staleCount >= 2) {
          this.onProgress({ message: `Done! Captured ${screenshots.length} pages.`, percent: 90 });
          break;
        }
        await this._wait(1000);
        continue;
      }

      staleCount = 0;
      screenshots.push(buffer);
      lastBuffer = buffer;

      this.onProgress({
        message: `Captured page ${screenshots.length}...`,
        percent: Math.min(85, 5 + screenshots.length * 2),
      });

      // Press ArrowRight to go to next slide
      await this.page.keyboard.press('ArrowRight');
      await this._wait(800);
    }

    // Fallback if nothing was captured
    if (screenshots.length === 0) {
      const buffer = await this.page.screenshot({ type: 'png' });
      screenshots.push(buffer);
    }

    return screenshots;
  }

  async _authenticate() {
    if (!this.email) return;

    try {
      // Look for an email input on the page
      const emailInput = await this.page.waitForSelector(
        'input[type="email"], input[name*="email" i], input[placeholder*="email" i]',
        { timeout: 5000 }
      );

      if (emailInput) {
        this.onProgress({ message: 'Entering credentials...' });
        await emailInput.click();
        await emailInput.type(this.email, { delay: 30 });

        // Fill password if there's a field and we have one
        if (this.password) {
          const passInput = await this.page.$(
            'input[type="password"], input[name*="passcode" i], input[name*="password" i]'
          );
          if (passInput) {
            await passInput.click();
            await passInput.type(this.password, { delay: 30 });
          }
        }

        // Submit
        const submitBtn = await this.page.$(
          'button[type="submit"], input[type="submit"]'
        );
        if (submitBtn) {
          await submitBtn.click();
        } else {
          await this.page.keyboard.press('Enter');
        }

        // Wait for navigation / viewer to load
        await this.page.waitForNavigation({ waitUntil: 'networkidle2', timeout: 30000 }).catch(() => {});
        await this._wait(4000);
      }
    } catch (_e) {
      this.onProgress({ message: 'No login required, proceeding...' });
    }
  }

  async _waitForImages() {
    await this.page.evaluate(() => {
      return new Promise((resolve) => {
        const imgs = [...document.querySelectorAll('img')].filter(
          (img) => !img.complete && img.offsetWidth > 100
        );
        if (imgs.length === 0) return resolve();
        let done = 0;
        const check = () => { done++; if (done >= imgs.length) resolve(); };
        imgs.forEach((img) => {
          img.addEventListener('load', check);
          img.addEventListener('error', check);
        });
        setTimeout(resolve, 8000);
      });
    });
  }

  _wait(ms) {
    return new Promise((r) => setTimeout(r, ms));
  }
}

module.exports = { Grabber };
