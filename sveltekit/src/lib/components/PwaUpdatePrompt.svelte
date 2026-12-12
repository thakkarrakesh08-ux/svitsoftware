<script lang="ts">
	import { onMount } from 'svelte';

	let registration: ServiceWorkerRegistration | null = null;
	let updateAvailable = $state(false);

	function activateUpdate() {
		const waitingWorker = registration?.waiting;
		if (!waitingWorker) return;

		updateAvailable = false;
		navigator.serviceWorker.addEventListener(
			'controllerchange',
			() => window.location.reload(),
			{ once: true }
		);
		waitingWorker.postMessage({ type: 'SKIP_WAITING' });
	}

	onMount(() => {
		if (!('serviceWorker' in navigator)) return;

		let mounted = true;
		const onUpdateFound = () => {
			const installingWorker = registration?.installing;
			installingWorker?.addEventListener('statechange', () => {
				if (installingWorker.state === 'installed' && navigator.serviceWorker.controller) {
					updateAvailable = true;
				}
			});
		};

		navigator.serviceWorker
			.register('/sw.js')
			.then((nextRegistration) => {
				if (!mounted) return;
				registration = nextRegistration;
				registration.addEventListener('updatefound', onUpdateFound);
				if (registration.waiting && navigator.serviceWorker.controller) updateAvailable = true;
			})
			.catch((error) => {
				console.error('SVIT CAMPUS360 service worker registration failed.', error);
			});

		return () => {
			mounted = false;
			registration?.removeEventListener('updatefound', onUpdateFound);
		};
	});
</script>

{#if updateAvailable}
	<aside class="update-prompt" role="status" aria-live="polite">
		<span>A new SVIT CAMPUS360 version is ready.</span>
		<button type="button" class="update-button" onclick={activateUpdate}>Update now</button>
		<button
			type="button"
			class="dismiss-button"
			aria-label="Dismiss update notice"
			onclick={() => (updateAvailable = false)}>Later</button
		>
	</aside>
{/if}

<style>
	.update-prompt {
		position: fixed;
		z-index: 1000;
		right: 1rem;
		bottom: 1rem;
		left: 1rem;
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: center;
		gap: 0.75rem;
		padding: 0.9rem 1rem;
		border: 1px solid #d5deeb;
		border-radius: 0.75rem;
		background: #fff;
		box-shadow: 0 0.75rem 2rem #142b4a26;
		color: #172033;
	}

	button {
		min-height: 2.75rem;
		padding: 0.5rem 0.9rem;
		border: 0;
		border-radius: 0.5rem;
		font: inherit;
		cursor: pointer;
	}

	.update-button {
		background: #142b4a;
		color: #fff;
	}

	.dismiss-button {
		background: transparent;
		color: #142b4a;
	}
</style>
