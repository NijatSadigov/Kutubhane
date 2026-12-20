// The reader's avatar, wherever it appears.
//
// Their colour and their photo are chosen on one screen and shown on two:
// the profile and the button in the top bar. Fetching the settings twice per
// page would be two requests for four bytes of answer, so this caches the
// promise at module scope — one request per load of the app shell, shared.
//
// `refreshProfileLook()` is what the customise screen calls after saving, so
// the header catches up without a reload.

import { useEffect, useState } from 'react';
import api from '../api/axios';

const DEFAULT = { hex: '#0E3159', photo: '' };

let cached = null;
const listeners = new Set();

function read() {
  if (!cached) {
    cached = api.get('/profile/settings')
      .then(({ data }) => ({
        // Only an approved photo. A pending one belongs on the customise
        // screen, where it is labelled as waiting — in the top bar it would
        // read as the reader's avatar, which is what it is not yet.
        hex: data.colors?.[data.settings?.avatar_color] || DEFAULT.hex,
        photo: data.settings?.photo_status === 'APPROVED' ? data.settings.photo_url : '',
      }))
      // A header that cannot load a colour shows the default one. It is not
      // worth an error state in the corner of every page.
      .catch(() => DEFAULT);
  }
  return cached;
}

export function refreshProfileLook() {
  cached = null;
  read().then((look) => listeners.forEach((fn) => fn(look)));
}

export function useProfileLook() {
  const [look, setLook] = useState(DEFAULT);
  useEffect(() => {
    let alive = true;
    read().then((l) => { if (alive) setLook(l); });
    const fn = (l) => { if (alive) setLook(l); };
    listeners.add(fn);
    return () => { alive = false; listeners.delete(fn); };
  }, []);
  return look;
}
