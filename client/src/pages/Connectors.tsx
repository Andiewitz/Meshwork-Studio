import { Helmet } from "react-helmet-async";
import { LinkIcon } from "@heroicons/react/24/outline";
import { Link } from "wouter";

export default function Connectors() {
  return (
    <div className="flex min-h-[70vh] items-center justify-center px-6 py-12">
      <Helmet>
        <title>Connectors</title>
      </Helmet>
      <div className="w-full max-w-md text-center">
        <div className="paper dashboard-secondary mx-auto flex h-14 w-14 items-center justify-center rounded-[14px] border-[1.5px] dashboard-border">
          <LinkIcon className="h-6 w-6" aria-hidden="true" />
        </div>
        <h1 className="dashboard-ink mt-6 text-2xl font-semibold tracking-tight">
          Connectors
        </h1>
        <p className="dashboard-secondary mt-3 text-sm leading-relaxed">
          Connectors will let you bring external services into your projects.
          They’re not available yet.
        </p>
        <Link href="/home" className="btn mt-6 px-4 text-sm">
          Back to projects
        </Link>
      </div>
    </div>
  );
}
