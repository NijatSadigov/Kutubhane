// myredbookshelf — the reader-facing social app described in
// design_handoff_myredbookshelf/README.md.
//
// It lives under /app alongside the existing role dashboards rather than
// replacing them, so the working library system keeps running while this is
// built out screen by screen.

import { Routes, Route } from 'react-router-dom';
import AppShell from './components/AppShell';
import Catalogue from './pages/Catalogue';
import Discover from './pages/Discover';
import BookDetail from './pages/BookDetail';
import MyShelf from './pages/MyShelf';
import MyBooks from './pages/MyBooks';
import ProfileCustomise from './pages/ProfileCustomise';
import ReaderProfile from './pages/ReaderProfile';
import Challenges from './pages/Challenges';
import Reader from './pages/Reader';

export default function MrbApp() {
  return (
    <Routes>
      {/* The e-reader is the whole window — a book with the site's header and
          search bar above it is not a book. So it sits outside AppShell
          rather than inside it. */}
      <Route path="read/:id" element={<Reader />} />

      <Route
        path="*"
        element={(
          <AppShell>
            <Routes>
              <Route index element={<Discover />} />
              <Route path="catalogue" element={<Catalogue />} />
              <Route path="book/:editionId" element={<BookDetail />} />
              <Route path="challenges" element={<Challenges />} />
              <Route path="shelf" element={<MyShelf />} />
              <Route path="books" element={<MyBooks />} />
              <Route path="customise" element={<ProfileCustomise />} />
              <Route path="reader/:id" element={<ReaderProfile />} />
            </Routes>
          </AppShell>
        )}
      />
    </Routes>
  );
}
