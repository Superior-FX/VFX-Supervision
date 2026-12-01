import { Navigate, Route, Routes } from "react-router-dom";
import AuthGate from "./components/AuthGate.jsx";
import DataGate from "./components/DataGate.jsx";
import Layout from "./components/Layout.jsx";
import { AuthProvider } from "./lib/auth.jsx";
import Home from "./pages/Home.jsx";
import Dashboard from "./pages/Dashboard.jsx";
import Capture from "./pages/Capture.jsx";
import CaptureReports from "./pages/CaptureReports.jsx";
import ScriptBreakdown from "./pages/ScriptBreakdown.jsx";
import ScriptReports from "./pages/ScriptReports.jsx";
import ShotBoard from "./pages/ShotBoard.jsx";
import ShotDetail from "./pages/ShotDetail.jsx";
import PostReports from "./pages/PostReports.jsx";
import Review from "./pages/Review.jsx";
import EditViewer from "./pages/EditViewer.jsx";
import Delivery from "./pages/Delivery.jsx";
import Upload from "./pages/Upload.jsx";
import ArtistReport from "./pages/ArtistReport.jsx";
import ArtistReview from "./pages/ArtistReview.jsx";
import ArtistAssignments from "./pages/ArtistAssignments.jsx";
import Help from "./pages/Help.jsx";
import Team from "./pages/Team.jsx";
import ClientLinks from "./pages/ClientLinks.jsx";
import ClientReview from "./pages/ClientReview.jsx";

export default function App() {
  return (
    <Routes>
      {/* Client review links: public, outside sign-in and the team's data. */}
      <Route path="/r/:token" element={<ClientReview />} />
      <Route
        path="/*"
        element={
          <AuthProvider>
            <AuthGate>
              <DataGate>
                <AppRoutes />
              </DataGate>
            </AuthGate>
          </AuthProvider>
        }
      />
    </Routes>
  );
}

function AppRoutes() {
  return (
    <Routes>
      <Route path="/" element={<Home />} />
      {/* Sign-in happens in AuthGate; an old /login bookmark just goes home. */}
      <Route path="/login" element={<Navigate to="/" replace />} />

      <Route element={<Layout />}>
        <Route path="/dashboard" element={<Dashboard />} />
        <Route path="/capture" element={<Capture />} />
        <Route path="/capture-reports" element={<CaptureReports />} />
        <Route path="/breakdown" element={<ScriptBreakdown />} />
        <Route path="/script-reports" element={<ScriptReports />} />
        <Route path="/board" element={<ShotBoard />} />
        <Route path="/client-review" element={<ClientLinks />} />
        <Route path="/post-reports" element={<PostReports />} />
        <Route path="/shot/:shotId" element={<ShotDetail />} />
        <Route path="/review" element={<Review />} />
        <Route path="/edit-viewer" element={<EditViewer />} />
        <Route path="/delivery" element={<Delivery />} />
        <Route path="/upload" element={<Upload />} />
        <Route path="/artist-report" element={<ArtistReport />} />
        <Route path="/artist-review" element={<ArtistReview />} />
        <Route path="/artist-assignments" element={<ArtistAssignments />} />
        <Route path="/help" element={<Help />} />
        <Route path="/team" element={<Team />} />
      </Route>
    </Routes>
  );
}
