// Dummy scope and logic analyzer captures for UI development without hardware.
// app.js loads this only for file:// and localhost pages. It is not listed in
// CMakeLists.txt, so it never ends up in the firmware.
(() => {
    const SCOPE_SAMPLES_PER_CH = 2000;
    const SCOPE_REFRESH_MS = 500;
    const CAPTURE_DELAY_MS = 150;

    let hardwareSeen = false;
    let scopeTimer = null;
    let logicTimer = null;
    window.addEventListener('pico-telemetry-update', () => { hardwareSeen = true; });

    function toBase64(bytes) {
        let binary = '';
        for (let i = 0; i < bytes.length; i += 0x8000) {
            binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
        }
        return btoa(binary);
    }

    const frac = x => x - Math.floor(x);

    // Voltage per analog channel; t runs from -0.5 to 0.5 across the capture
    const analogSignals = [
        t => (frac(t * 5) < 0.3 ? 3.0 : 0.2),
        t => 1.6 + 1.1 * Math.sin(2 * Math.PI * t * 3),
        t => 0.5 + 1.5 * Math.abs(2 * frac(t * 4) - 1),
        t => 2.5 + 0.4 * frac(t * 7)
    ];

    function sendScopeFrame(tb, mask) {
        const channels = [0, 1, 2, 3].filter(ch => mask & (1 << ch));
        const raw = new Uint16Array(SCOPE_SAMPLES_PER_CH * channels.length);
        let index = 0;
        for (let i = 0; i < SCOPE_SAMPLES_PER_CH; i++) {
            const t = i / SCOPE_SAMPLES_PER_CH - 0.5;
            for (const ch of channels) {
                const volts = analogSignals[ch](t) + (Math.random() - 0.5) * 0.01;
                raw[index++] = Math.max(0, Math.min(ADC_MAX, Math.round((volts / ADC_REF_V) * ADC_MAX)));
            }
        }
        const data = JSON.stringify({ tb, mask, data: toBase64(new Uint8Array(raw.buffer)) });
        evtSource.dispatchEvent(new MessageEvent('scope', { data }));
    }

    // [period, high time] in 1/1000 of the capture, for D1..D8
    const digitalSignals = [
        [50, 25], [160, 67], [90, 15], [200, 150], [33, 11], [120, 60], [250, 25], [400, 280]
    ];

    function sendLogicCapture(rate, generation) {
        const samples = new Uint8Array(NUM_SAMPLES);
        for (let i = 0; i < samples.length; i++) {
            const pos = (i / samples.length) * 1000;
            digitalSignals.forEach(([period, high], ch) => {
                const shifted = pos + ch * 7;
                // D2 alternates between two pulse widths so neighbouring cycles differ
                const width = ch === 1 && Math.floor(shifted / period) % 2 ? high / 3 : high;
                if (shifted % period < width) samples[i] |= 1 << ch;
            });
        }

        // Same [value, count] run-length encoding as the firmware
        const rle = [];
        for (let i = 0; i < samples.length;) {
            let count = 1;
            while (count < 255 && samples[i + count] === samples[i]) count++;
            rle.push(samples[i], count);
            i += count;
        }

        window.dispatchEvent(new CustomEvent('pico-logic-rx', {
            detail: { rate, generation, data: toBase64(Uint8Array.from(rle)) }
        }));
    }

    const realFetch = window.fetch.bind(window);
    window.fetch = (url, options) => {
        const request = typeof url === 'string' ? new URL(url, 'http://demo') : null;
        if (hardwareSeen || !request || !['/scope', '/logic'].includes(request.pathname)) {
            return realFetch(url, options);
        }

        const param = name => Number(request.searchParams.get(name));
        if (request.pathname === '/scope') {
            clearInterval(scopeTimer);
            clearTimeout(scopeTimer);
            if (param('run')) {
                const send = () => sendScopeFrame(param('tb'), param('mask'));
                scopeTimer = param('mode') === 1
                    ? setTimeout(send, CAPTURE_DELAY_MS)
                    : setInterval(send, SCOPE_REFRESH_MS);
            }
        } else {
            clearTimeout(logicTimer);
            if (param('run')) {
                logicTimer = setTimeout(() => sendLogicCapture(param('rate'), param('gen')), CAPTURE_DELAY_MS);
            }
        }
        return Promise.resolve(new Response('OK'));
    };

    console.info('PicoLab demo data active: press Run in the Oscilloscope or Logic Analyzer.');
})();
