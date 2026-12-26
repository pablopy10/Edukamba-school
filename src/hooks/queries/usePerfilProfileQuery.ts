import { useQuery } from "@tanstack/react-query";
import { fetchSessionProfile } from "@/lib/sessionProfile";
import { qk } from "./keys";

export type PerfilDbRow = {
  full_name: string | null;
  phone: string | null;
  language: string | null;
  role: string | null;
  school_id: string | null;
};

async function fetchPerfil(userId: string): Promise<PerfilDbRow | null> {
  const data = await fetchSessionProfile(userId);
  if (!data) return null;
  return {
    full_name: data.full_name,
    phone: data.phone,
    language: data.language,
    role: data.role,
    school_id: data.school_id,
  };
}

export function usePerfilProfileQuery(userId: string | undefined) {
  return useQuery({
    queryKey: qk.perfilProfile(userId),
    queryFn: () => fetchPerfil(userId!),
    enabled: !!userId,
    staleTime: 1000 * 60 * 2,
    gcTime: 1000 * 60 * 60 * 24 * 14,
    networkMode: "offlineFirst",
  });
}
