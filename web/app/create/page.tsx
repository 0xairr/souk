import { CreateForm } from "@/components/CreateForm";

export const metadata = { title: "Create a drop on Souk" };

export default function CreatePage() {
  return (
    <section className="section">
      <div className="page-head">
        <h1>Create a drop</h1>
        <p className="lede">
          Launch an NFT collection that only Agent ID holders can mint. Fill in the drop, add the art, then give the
          sentence to your agent. You approve the transaction; Souk never signs anything for you.
        </p>
      </div>
      <CreateForm />
    </section>
  );
}
