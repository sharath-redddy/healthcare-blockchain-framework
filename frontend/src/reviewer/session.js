// This module has no application imports, storage adapters or network clients.
export const lifetime = 15 * 60 * 1000;
export const maxBytes = 32 * 1024;
export const maxUploads = 5;
export const patients = Object.freeze(['Mira Vale', 'Noah Linden']);
export const doctors = Object.freeze(['Dr. Nila Reed', 'Dr. Evan Lake']);
export const sample = 'Fictional follow-up • Resting heart rate 72 bpm. Blood pressure 116/74 mmHg. Review in six months.';

const encoder = new TextEncoder();
export async function createSession() {
  const expires = Date.now() + lifetime;
  let key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  const records = [];
  const access = patients.map(() => doctors.map(() => false));
  const events = [];
  let serial = 0;
  let busy = false;

  function close() {
    key = null;
    records.length = events.length = 0;
    access.forEach(row => row.fill(false));
  }

  function check() {
    if (!key || Date.now() >= expires) {
      close();
      throw new Error('Demo ended. Start a new session.');
    }
  }

  function log(action) {
    events.unshift({ id: 'SIM-' + ++serial, action });
    if (events.length > 30) events.pop();
  }

  async function seal(owner, title, bytes) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ciphertext = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, bytes);
    check();
    records.push({ owner, title, iv, ciphertext, id: crypto.randomUUID() });
  }

  await seal(0, 'Blood count', encoder.encode('Fictional CBC • Haemoglobin 13.6 g/dL. White cells 6.4 × 10⁹/L. Routine review.'));
  await seal(1, 'Physiotherapy note', encoder.encode('Fictional visit • Ankle mobility improved. Continue gentle range-of-motion exercises for two weeks.'));
  log('Two fictional records encrypted');

  // Issue only the operations needed for each simulated profile.
  function profile(role, index = 0) {
    check();
    if (role === 'Administrator' && index === 0) {
      return { summary() {
        check();
        return { documents: records.length, grants: access.flat().filter(Boolean).length,
          events: events.map(event => ({ ...event })) };
      } };
    }
    const patient = role === 'Patient';
    if (!Number.isInteger(index) || !(patient ? patients : doctors)[index] || (!patient && role !== 'Doctor')) {
      throw new Error('Unknown demo profile.');
    }
    function allowed(owner) {
      return patient ? owner === index : access[owner][index];
    }
    const viewer = {
      list() {
        check();
        return records.filter(r => patient ? r.owner === index : true).map(({ id, owner, title }) => ({
          id, owner, title: allowed(owner) ? title : 'Private record', allowed: allowed(owner),
        }));
      },
      async read(id) {
        check();
        const record = records.find(r => r.id === id);
        if (!record || !allowed(record.owner)) {
          log('Access denied to ' + (patient ? patients : doctors)[index]);
          throw new Error('Access denied. Only a patient can grant access to their records.');
        }
        const data = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: record.iv }, key, record.ciphertext);
        check();
        if (!allowed(record.owner)) throw new Error('Access revoked.');
        log((patient ? patients : doctors)[index] + ' opened ' + record.title);
        return new TextDecoder().decode(data);
      },
    };
    if (!patient) return viewer;
    return {
      ...viewer,
      permissions() { check(); return [...access[index]]; },
      consent(doctor, grant) {
        check();
        if (!Number.isInteger(doctor) || !doctors[doctor] || typeof grant !== 'boolean') {
          throw new Error('Invalid demo permission.');
        }
        access[index][doctor] = grant;
        log(patients[index] + (grant ? ' granted access to ' : ' revoked access for ') + doctors[doctor]);
      },
      async upload(file) {
        check();
        if (busy || records.length >= patients.length + maxUploads) throw new Error('Upload limit reached. Reset to start again.');
        if (!(file instanceof File) || !/\.txt$/i.test(file.name) || !file.size || file.size > maxBytes) {
          throw new Error('Choose a nonempty synthetic .txt file up to 32 KiB.');
        }
        busy = true;
        try {
          const bytes = await file.arrayBuffer();
          check();
          if (!new TextDecoder('utf-8', { fatal: true }).decode(bytes).trim() || new Uint8Array(bytes).includes(0)) {
            throw new Error('Choose a plain text document.');
          }
          const title = 'Clinical note ' + (records.length - patients.length + 1);
          await seal(index, title, bytes);
          log(patients[index] + ' encrypted ' + title);
        } finally {
          busy = false;
        }
      },
    };
  }
  return { profile, close, expires };
}
