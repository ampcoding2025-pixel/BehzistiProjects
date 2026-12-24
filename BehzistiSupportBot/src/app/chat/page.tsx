import { redirect } from "next/navigation";

/** Legacy /chat → knowledge library (upload + shared docs) before playground chat. */
export default function ChatPage() {
  redirect("/knowledge");
}
