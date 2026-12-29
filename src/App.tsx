import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Route, Routes, useParams, useSearchParams } from "react-router-dom";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { Analytics } from "@vercel/analytics/react";
import { SpeedInsights } from "@vercel/speed-insights/react";
import { ThemeProvider } from "next-themes";
import { Layout } from "@/components/Layout";
import { SiteProvider } from "@/components/SiteProvider";
import { GUIDES } from "@/lib/shows";
import FeedbackPage from "@/pages/FeedbackPage";
import GuidePage from "@/pages/GuidePage";
import MapPage from "@/pages/MapPage";
import NotFound from "@/pages/NotFound";
import PicksPage from "@/pages/PicksPage";
import Privacy from "@/pages/Privacy";
import SavedPage from "@/pages/SavedPage";
import SearchPage from "@/pages/SearchPage";
import ShowPage from "@/pages/ShowPage";
import TonightPage from "@/pages/TonightPage";
import VenuePage from "@/pages/VenuePage";
import VenuesPage from "@/pages/VenuesPage";
import WeekPage from "@/pages/WeekPage";
import WorthPage from "@/pages/WorthPage";

const queryClient = new QueryClient();

/** "?map=1" is the "Open the map" link on the plain venue pages. */
function VenueRoute() {
  const { venueId } = useParams();
  const [params] = useSearchParams();
  return params.has("map") ? <MapPage key={venueId} openVenueId={venueId} /> : <VenuePage />;
}

const App = () => (
  <QueryClientProvider client={queryClient}>
    {/* The script in index.html reads the same key, so the first paint already has the right colors. */}
    <ThemeProvider attribute="class" storageKey="backstagemap_theme" defaultTheme="system" enableSystem>
      <TooltipProvider>
        <Toaster />
        <Sonner />
        <BrowserRouter>
          <SiteProvider>
            <Routes>
              <Route element={<Layout />}>
                <Route path="/" element={<MapPage />} />
                <Route path="/tonight" element={<TonightPage />} />
                <Route path="/week" element={<WeekPage />} />
                <Route path="/search" element={<SearchPage />} />
                <Route path="/saved" element={<SavedPage />} />
                <Route path="/picks" element={<PicksPage />} />
                <Route path="/worth-going-out" element={<WorthPage />} />
                <Route path="/feedback" element={<FeedbackPage />} />
                <Route path="/privacy" element={<Privacy />} />
                <Route path="/event/:eventId/:eventSlug?" element={<ShowPage />} />
                <Route path="/venues" element={<VenuesPage />} />
                <Route path="/venue/:venueId/:venueSlug?" element={<VenueRoute />} />
                {GUIDES.map(({ path }) => (
                  <Route key={path} path={path} element={<GuidePage />} />
                ))}
                {/* ADD ALL CUSTOM ROUTES ABOVE THE CATCH-ALL "*" ROUTE */}
                <Route path="*" element={<NotFound />} />
              </Route>
            </Routes>
          </SiteProvider>
        </BrowserRouter>
      </TooltipProvider>
    </ThemeProvider>
    <Analytics />
    <SpeedInsights />
  </QueryClientProvider>
);

export default App;
