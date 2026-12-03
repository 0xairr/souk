import { redirect } from "next/navigation";

// The judges page became the analytics page; old links keep working.
export default function JudgesPage() {
  redirect("/stats");
}
