import { ContactsClient } from "@/components/contacts/contacts-client";
import { requirePage } from "@/server/roles/guard";

export const dynamic = "force-dynamic";

export default async function ContactsPage() {
  await requirePage("contacts");
  return <ContactsClient />;
}
