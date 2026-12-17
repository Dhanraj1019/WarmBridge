import { useGetHealthQuery } from "./services/api";

export default function App() {
  const { data, isLoading, isError } = useGetHealthQuery();

  if (isLoading) return <p>Connecting to AWS...</p>;

  if (isError) return <p>Backend connection failed.</p>;

  return (
    <div>
      <h1>WarmBridge</h1>
      <p>Backend status: {data?.data.status}</p>
      <p>Request ID: {data?.requestId}</p>
    </div>
  );
}