import { CreateForm } from "@/components/CreateForm";

export const metadata = { title: "Create a drop on Souk" };

export default function CreatePage() {
  return (
    <div className="wrap pg">
      <div className="page-head">
        <h1>Create a drop</h1>
        <p className="lede">A collection only Agent ID holders can mint. Fill it in, then hand the line to your agent; you approve the transaction.</p>
      </div>
      <CreateForm />
    </div>
  );
}
