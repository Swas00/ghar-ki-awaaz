import { Suspense } from "react";
import App from "@/components/App";

async function JoinWithCode({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  return <App joinCode={code.slice(0, 6).toUpperCase()} />;
}

export default function JoinPage(props: PageProps<"/join/[code]">) {
  return (
    <Suspense fallback={<main className="flex-1" />}>
      <JoinWithCode params={props.params} />
    </Suspense>
  );
}
