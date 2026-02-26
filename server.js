const express = require('express');
const path = require('path');
const crypto = require('crypto');
const { BrowserManager } = require('./lib/browser-manager');
const { Grabber } = require('./lib/grabber');
const { buildPdf } = require('./lib/pdf-builder');

const app = express();
const PORT = process.env.PORT || 3456;

// In-memory store for jobs
const jobs = new Map();

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// Start a grab job — returns a job ID immediately
app.post('/grab', (req, res) => {
  const { url, email, password } = req.body;
  if (!url) return res.status(400).json({ error: 'URL is required' });

  const jobId = crypto.randomBytes(8).toString('hex');
  jobs.set(jobId, { status: 'running', progress: [], pdf: null, error: null });

  // Run the grab in the background
  runGrab(jobId, url, email, password);

  res.json({ jobId });
});

// SSE endpoint for progress updates
app.get('/progress/:jobId', (req, res) => {
  const job = jobs.get(req.params.jobId);
  if (!job) return res.status(404).json({ error: 'Job not found' });

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders();

  // Send any progress events already queued
  let sent = 0;
  const interval = setInterval(() => {
    while (sent < job.progress.length) {
      res.write(`data: ${JSON.stringify(job.progress[sent])}\n\n`);
      sent++;
    }

    if (job.status === 'done') {
      res.write(`data: ${JSON.stringify({ done: true, message: 'PDF ready!', percent: 100 })}\n\n`);
      clearInterval(interval);
      res.end();
    } else if (job.status === 'error') {
      res.write(`data: ${JSON.stringify({ error: true, message: job.error })}\n\n`);
      clearInterval(interval);
      res.end();
    }
  }, 200);

  req.on('close', () => clearInterval(interval));
});

// Download the finished PDF
app.get('/download/:jobId', (req, res) => {
  const job = jobs.get(req.params.jobId);
  if (!job) return res.status(404).json({ error: 'Job not found' });
  if (!job.pdf) return res.status(404).json({ error: 'PDF not ready yet' });

  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${job.filename || 'document'}.pdf"`);
  res.send(job.pdf);

  // Clean up after download
  setTimeout(() => jobs.delete(req.params.jobId), 30000);
});

async function runGrab(jobId, url, email, password) {
  const job = jobs.get(jobId);
  const browserManager = new BrowserManager();

  const sendProgress = (data) => {
    console.log(`[${jobId}] ${data.message || ''}`);
    job.progress.push(data);
  };

  try {
    sendProgress({ message: 'Launching browser...', percent: 1 });
    const page = await browserManager.newPage();

    const grabber = new Grabber(page, { url, email, password, onProgress: sendProgress });
    const screenshots = await grabber.grab();

    sendProgress({ message: `Building PDF from ${screenshots.length} pages...`, percent: 90 });
    const pdfBuffer = await buildPdf(screenshots);

    // Try to get a filename from the page title
    let filename = 'document';
    try {
      const title = await page.title();
      if (title) {
        filename = title.replace(/[^a-zA-Z0-9_\- ]/g, '').trim().substring(0, 80) || 'document';
      }
    } catch (_e) {}

    job.pdf = pdfBuffer;
    job.filename = filename;
    job.status = 'done';

    console.log(`[${jobId}] Done — ${screenshots.length} pages, ${(pdfBuffer.length / 1024).toFixed(0)}KB`);
  } catch (err) {
    console.error(`[${jobId}] Error:`, err.message);
    job.error = err.message;
    job.status = 'error';
  } finally {
    await browserManager.close();
  }
}

app.listen(PORT, () => {
  console.log(`\n  PDF Grabber running at http://localhost:${PORT}\n`);
});
