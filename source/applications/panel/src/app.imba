import './base.imba'
import './pages/connections/avatar-picker.imba'
import './pages/overview/journal.imba'
import './pages/access/security.imba'
import './pages/settings/settings.imba'
import './shell.imba'
import './pages/overview/home.imba'
import './pages/connections/connections.imba'
import './pages/routes/routes.imba'
import './pages/engines/protocols.imba'
import './pages/engines/engines.imba'
import './pages/engines/methods.imba'
import './dialogs.imba'
import './pages/auth/auth.imba'
import {initLanguage, t} from './locales/i18n.imba'
import {Store} from './store.imba'

await initLanguage!

const store = new Store
const meta = window.document.querySelector('meta[name="outpost-surface"]')
const surface = meta ? meta.getAttribute('content') : 'admin'

tag App
	get install?
		return true if surface == 'setup'
		const params = new URLSearchParams(window.location.search)
		window.location.pathname.startsWith('/admin') and !store.path.startsWith('/onboarding') and params.get('preview') == 'setup'

	def mount
		if install?
			window.document.title = "Outpost · {t('title.setup')}"
		else
			store.start!

	def unmount
		store.destroy! unless install?

	<self>
		if install?
			<outpost-setup store=store>
		elif store.path.startsWith('/onboarding')
			<outpost-onboarding store=store>
		elif store.path.startsWith('/login')
			<outpost-login store=store>
		elif store.path.startsWith('/invite')
			<outpost-invite store=store>
		elif store.loading or (!store.data and !store.error)
			<div.loading>
				<outpost-icon name="spinner-gap">
				<span> t('loading')
		elif store.error and !store.data
			<div.loading><div.outpost-error> store.error; <button.outpost-button.small @click=store.load> t('Повторить')
		else
			<outpost-shell store=store>
			if store.dialog == 'connection'
				<outpost-connection-modal key=store.dialogKey store=store>
			elif store.dialog == 'connect'
				<outpost-connect-modal key=store.dialogKey store=store>
			elif store.dialog == 'archive'
				<outpost-archive-modal key=store.dialogKey store=store>
			elif store.dialog == 'confirm'
				<outpost-confirm-modal key=store.dialogKey store=store>
			elif store.dialog == 'method'
				<outpost-method-editor key=store.dialogKey store=store>
			elif store.dialog == 'engine'
				<outpost-engine-modal key=store.dialogKey store=store>
			elif store.dialog == 'backup'
				<outpost-backup-modal key=store.dialogKey store=store>
			elif store.dialog == 'token'
				<outpost-token-modal key=store.dialogKey store=store>
			elif store.dialog == 'passkey'
				<outpost-passkey-modal key=store.dialogKey store=store>

	css
		.loading min-height: 100vh; display: flex; align-items: center; justify-content: center; gap: 12px; color: #69748D
		.loading > outpost-icon font-size: 26px; animation: spin 1s linear infinite
		@keyframes spin
			to transform: rotate(360deg)

imba.mount <App>
