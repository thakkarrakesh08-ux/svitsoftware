import type { SupabaseClient } from '@supabase/supabase-js';

declare global {
	namespace App {
		interface Locals {
			supabase: SupabaseClient;
		}

		// interface PageState {}
		// interface Platform {}
	}
}

export {};
