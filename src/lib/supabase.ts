import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const anon = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

export const supabase: SupabaseClient | null = url && anon ? createClient(url, anon) : null;

export interface Experience {
  id: string;
  place_key: string;
  place_name: string;
  author_name: string;
  rating: number;
  text: string;
  topic: string | null;
  photo_path: string | null;
  created_at: string;
  user_id: string;
}

export function photoUrl(path: string | null): string | undefined {
  if (!supabase || !path) return undefined;
  return supabase.storage.from('bock-experience-photos').getPublicUrl(path).data.publicUrl;
}

export async function loadExperiences(placeKey: string): Promise<Experience[]> {
  if (!supabase) return [];
  const { data, error } = await supabase.from('bock_experiences').select('*').eq('place_key', placeKey).order('created_at', { ascending: false }).limit(50);
  if (error) throw error;
  return data as Experience[];
}

export async function addExperience(e: { place_key: string; place_name: string; rating: number; text: string; topic?: string; author_name: string; photo?: File }) {
  if (!supabase) throw new Error('Login ist nicht eingerichtet');
  const { data: u } = await supabase.auth.getUser();
  if (!u.user) throw new Error('Bitte zuerst anmelden');
  let photo_path: string | null = null;
  if (e.photo) {
    const ext = e.photo.type.split('/')[1] ?? 'jpg';
    photo_path = `${u.user.id}/${crypto.randomUUID()}.${ext}`;
    const up = await supabase.storage.from('bock-experience-photos').upload(photo_path, e.photo, { contentType: e.photo.type });
    if (up.error) throw up.error;
  }
  const { error } = await supabase.from('bock_experiences').insert({
    place_key: e.place_key,
    place_name: e.place_name,
    rating: e.rating,
    text: e.text,
    topic: e.topic ?? null,
    author_name: e.author_name || 'Anonym',
    photo_path,
  });
  if (error) throw error;
}

export async function deleteExperience(id: string) {
  if (!supabase) return;
  const { error } = await supabase.from('bock_experiences').delete().eq('id', id);
  if (error) throw error;
}
