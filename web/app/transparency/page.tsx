import { redirect } from "next/navigation";

// Transparency now lives on the analytics page; old links (llms.txt, skill.md, notes) keep working.
export default function TransparencyPage() {
  redirect("/stats#contracts");
}
