// How a person's name is read off the signed-in user.
//
// A plain module, not a corner of ProfileModal.jsx, where these lived. Three
// screens import them and a file that exports both components and helpers
// breaks fast refresh — which is the lint error that was already standing
// there before this file existed.
//
// THE CONTRACT, which is the server's and is stated in full at the top of
// school-library-system/models/user.go:
//
//	name     is the whole display name. Print this. Never build a display
//	         name by joining parts.
//	surname  is the family-name part of it, for sorting.
//
// A name lives on the role's profile row — librarian, teacher, manager,
// student — and on the user row for a platform admin, who has no profile row
// at all. That is the whole reason these are functions rather than `user.name`.

export const displayName = (user) =>
    user?.librarian?.name
    || user?.teacher?.name
    || user?.manager?.name
    || user?.student?.name
    || user?.name || '';

export const displaySurname = (user) =>
    user?.librarian?.surname
    || user?.teacher?.surname
    || user?.manager?.surname
    || user?.student?.surname
    || user?.surname || '';

// The display name with its trailing surname removed: what an edit form's
// first box holds, and the inverse of models.ComposeName on the server.
//
// Anybody created before the surname column existed has none, so the whole
// name stays in the first box and an edit that does not touch it changes
// nothing. That is the point of storing the name whole.
export const givenName = (user) => {
    const name = displayName(user).trim();
    const surname = displaySurname(user).trim();
    if (!surname || name === surname) return name;
    return name.endsWith(' ' + surname)
        ? name.slice(0, name.length - surname.length - 1).trim()
        : name;
};
