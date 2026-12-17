import { CandidateProvider } from "@/components/candidate/CandidateProvider";

export default function PlayLayout({ children }: { children: React.ReactNode }) {
  return <CandidateProvider>{children}</CandidateProvider>;
}
