import { redirect } from "next/navigation";

// Transparency now lives on the judges page; old links (llms.txt, skill.md, notes) keep working.
export default function TransparencyPage() {
  redirect("/judges#transparency");
}
