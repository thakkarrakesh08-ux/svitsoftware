import { defineEnvVars } from '@sveltejs/kit/env';

export const variables = defineEnvVars({
	PUBLIC_SUPABASE_URL: {
		public: true,
		schema: (value) => value?.trim() || undefined,
		description: 'Supabase project URL.'
	},
	PUBLIC_SUPABASE_ANON_KEY: {
		public: true,
		schema: (value) => value?.trim() || undefined,
		description: 'Supabase anon/public key. Never put a service-role key here.'
	},
	PUBLIC_SITE_URL: {
		public: true,
		schema: (value) => {
			const siteUrl = value?.trim();
			if (!siteUrl) return undefined;
			const parsedUrl = new URL(siteUrl);
			const localHosts = new Set(['localhost', '127.0.0.1', '[::1]']);
			if (parsedUrl.protocol !== 'https:' && !localHosts.has(parsedUrl.hostname)) {
				throw new Error('PUBLIC_SITE_URL must use HTTPS outside localhost.');
			}
			return siteUrl;
		},
		description: 'Public application URL used in password reset links.'
	}
});
