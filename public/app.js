const form = document.getElementById('grab-form');
const grabBtn = document.getElementById('grab-btn');
const statusEl = document.getElementById('status');
const progressContainer = document.getElementById('progress-container');
const progressBar = document.getElementById('progress-bar');

function setStatus(msg, type) {
  statusEl.textContent = msg;
  statusEl.className = type || '';
}

function setProgress(pct) {
  progressContainer.classList.remove('hidden');
  progressBar.style.width = `${pct}%`;
}

function resetUI() {
  grabBtn.disabled = false;
  grabBtn.textContent = 'Grab PDF';
  progressBar.style.width = '0%';
}

form.addEventListener('submit', async (e) => {
  e.preventDefault();

  const url = document.getElementById('url').value.trim();
  const email = document.getElementById('email').value.trim();
  const password = document.getElementById('password').value.trim();
  if (!url) return;

  grabBtn.disabled = true;
  grabBtn.textContent = 'Grabbing...';
  statusEl.className = '';
  setStatus('Starting...');
  setProgress(0);

  try {
    // Step 1: Start the job
    const startRes = await fetch('/grab', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url, email, password }),
    });

    if (!startRes.ok) {
      const err = await startRes.json();
      throw new Error(err.error || 'Server error');
    }

    const { jobId } = await startRes.json();

    // Step 2: Listen for progress via SSE
    const done = await new Promise((resolve, reject) => {
      const evtSource = new EventSource(`/progress/${jobId}`);

      evtSource.onmessage = (event) => {
        try {
          const data = JSON.parse(event.data);

          if (data.message) setStatus(data.message);
          if (data.percent !== undefined) setProgress(data.percent);

          if (data.done) {
            evtSource.close();
            resolve(true);
          }
          if (data.error) {
            evtSource.close();
            reject(new Error(data.message));
          }
        } catch (_e) {}
      };

      evtSource.onerror = () => {
        evtSource.close();
        reject(new Error('Lost connection to server'));
      };
    });

    if (done) {
      // Step 3: Download the PDF
      setStatus('Downloading PDF...', 'success');
      const link = document.createElement('a');
      link.href = `/download/${jobId}`;
      link.click();
      setStatus('PDF downloaded!', 'success');
    }
  } catch (err) {
    setStatus(err.message || 'Something went wrong', 'error');
  } finally {
    resetUI();
  }
});
