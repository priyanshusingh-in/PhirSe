import { Route, Routes } from 'react-router';

import { AdminLayout } from './admin/AdminLayout';
import { AdminOverview } from './admin/AdminOverview';
import { PartnerArea } from './partner/PartnerArea';

export function App() {
  return (
    <Routes>
      <Route element={<AdminLayout />} path="/admin">
        <Route element={<AdminOverview />} index />
        <Route element={<AdminOverview />} path="*" />
      </Route>
      <Route element={<PartnerArea />} path="*" />
    </Routes>
  );
}
