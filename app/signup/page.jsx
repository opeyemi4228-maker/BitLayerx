import { pageMetadata } from "@/lib/seo";
import SignupClient from "./SignupClient";

// Server wrapper, so the route can declare its own title and canonical.
export const metadata = pageMetadata("/signup");

export default function Page() {
  return <SignupClient />;
}
