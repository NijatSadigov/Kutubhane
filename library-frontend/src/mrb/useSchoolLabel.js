// The school label the design shows in two places: the header pill
// ("Hədəf · Nizami Branch") and the Catalogue's eyebrow above the title. The
// prototype calls them `schoolLabel` and `branchShort`.
//
// Both screens used to fetch this separately; keeping it in one hook means the
// header and the page body can never disagree about which library you are in.
//
// WHICH school, though, is the whole question. This used to take the first
// entry from /public/stats, which is every school on the deployment ordered by
// name. With one school that is right by accident. With two it names whichever
// sorts first — a librarian at "Hədəf liseyi" was shown "Demo", because D
// comes before H — and the sidebar then tells somebody they are signed in to
// a school they have never heard of.
//
// So the signed-in user's own school wins, and the public list is only the
// fallback it always should have been: for a visitor who is not signed in at
// all, where the first school genuinely is the only answer available.

import { useContext, useEffect, useState } from 'react';
import api from '../api/axios';
import { AuthContext } from '../context/AuthContext';

// The branch the signed-in user belongs to, whichever role they hold.
const branchOf = (user) =>
  user?.student?.branch
  || user?.librarian?.branch
  || user?.teacher?.branch
  || null;

// Their school, when the sign-in payload carried it. Librarians, managers and
// teachers have School preloaded; a student has only their branch, which
// carries a school_id but not the school's name — that one is matched against
// the public list below.
const schoolOf = (user) =>
  user?.librarian?.school
  || user?.manager?.school
  || user?.teacher?.school
  || null;

export function useSchoolLabel() {
  const { user } = useContext(AuthContext);
  const [state, setState] = useState({ label: '', short: '' });

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const res = await api.get('/public/stats');
        const schools = res.data.schools || [];
        const branch = branchOf(user);

        // In order of how much we actually know: the user's own school, the
        // one their branch belongs to, and only then the first on the list.
        const own = schoolOf(user);
        const byBranch = branch?.school_id
          ? schools.find((s) => s.id === branch.school_id)
          : null;
        const school = schools.find((s) => s.id === own?.id) || byBranch || own || schools[0];

        if (!alive || !school) return;
        const branchName = branch?.name || '';
        setState({
          // A school with one branch is named by itself; naming the branch as
          // well would be noise.
          label: school.branches > 1 && branchName ? `${school.name} · ${branchName}` : school.name,
          short: branchName || school.name,
        });
      } catch { /* decorative — stay silent */ }
    })();
    return () => { alive = false; };
  }, [user]);

  return state;
}

export default useSchoolLabel;
