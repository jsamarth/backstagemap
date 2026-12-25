import { Link } from "react-router-dom";
import { usePageTitle } from "@/hooks/usePageTitle";
import { button, H1 } from "@/lib/ui";

export default function NotFound() {
  usePageTitle("Page not found");
  return (
    <div className="px-4 pb-7 pt-[18px] md:grid md:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] md:gap-12 md:px-7 md:pb-10 md:pt-8">
      <p className="mb-[22px] text-[112px] font-extrabold leading-[.8] tracking-[-.02em] stretch-narrow md:mb-0 md:text-[clamp(120px,21vw,310px)]">
        404
      </p>
      <div>
        <h1 className={H1}>This one's over</h1>
        <p className="mt-3 text-[17px] md:text-lg">The page doesn't exist, or the show has been taken down.</p>
        <div className="flex flex-wrap gap-2 pt-6">
          <Link to="/tonight" className={button("solid")}>
            See what's on tonight
          </Link>
          <Link to="/search" className={button()}>
            Search
          </Link>
        </div>
      </div>
    </div>
  );
}
