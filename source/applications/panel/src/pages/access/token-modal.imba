import {tokenScopes} from '@outpost/shared/api-scopes'
import './mcp.imba'
import {t} from '../../locales/i18n.imba'

tag outpost-token-modal
	store = null
	name = 'Codex MCP'
	access = 'manage'
	created = null
	busy = false
	copied = false
	error = null

	get permissions
		tokenScopes[access]

	get summary
		return t('network.token.read') if access == 'read'
		t('network.token.manage')

	def create
		return if busy
		busy = true
		store.hold = true
		error = null
		try
			created = await store.api('POST', '/api/v1/tokens', {
				name: name
				scopes: permissions
			})
			await store.load!
			await store.secure!
		catch issue
			error = issue.message
		finally
			store.hold = false
			busy = false
			imba.commit!

	def copy
		error = null
		try
			await window.navigator.clipboard.writeText(created.token)
			copied = true
		catch issue
			error = issue.message
		imba.commit!

	<self.outpost-modal-backdrop role="dialog" aria-modal="true" aria-label=t('API-токен') tabindex="-1" @click.self=store.close>
		<div.outpost-modal.token-modal>
			<header.outpost-modal-header>
				<span.outpost-modal-mark .success=created>
					<outpost-icon name=(created ? 'check' : 'key')>
				<div>
					<h2> created ? t('Токен готов') : t('Создать токен')
					<p> created ? t('Скопируйте токен — после закрытия он исчезнет.') : t('Токен для приложения или автоматизации.')
				<button.outpost-modal-close type="button" disabled=busy @click=store.close aria-label=t('action.close')><outpost-icon name="x">
			if created
				<div.outpost-modal-body>
					<div.token-label>
						<span> t('Ваш токен')
						<small> t('Показывается один раз')
					<div.token-secret>
						<code> created.token
						<button.token-copy type="button" @click=copy aria-label=(copied ? t('Токен скопирован') : t('Скопировать токен')) title=(copied ? t('Скопировано') : t('Скопировать'))>
							<outpost-icon name=(copied ? 'check' : 'copy')>
					<div.token-reminder.outpost-inline-note>
						<outpost-icon name=(access == 'read' ? 'eye' : 'wrench')>
						<span> summary
					<outpost-mcp-connection>
					if error
						<div.outpost-error role="alert" [mt:14px]> error
				<footer.outpost-modal-footer>
					<div.modal-actions>
						<button.outpost-button type="button" @click=store.close> t('Готово')
			else
				<div.outpost-modal-body>
					<div.modal-form>
						<label.outpost-field>
							<span> t('Название')
							<input bind=name autofocus autocomplete="off" placeholder=t('Например, Codex MCP')>
						<fieldset.access-options>
							<legend> t('Доступ')
							<div.access-grid>
								<label.access-option .selected=(access == 'read')>
									<span.access-icon><outpost-icon name="eye">
									<span.access-copy>
										<strong> t('Только чтение')
										<small> t('Состояние, трафик, подключения и маршруты без изменений')
									<input type="radio" bind=access value="read">
								<label.access-option .selected=(access == 'manage')>
									<span.access-icon><outpost-icon name="wrench">
									<span.access-copy>
										<strong> t('Управление')
										<small> t('Подключения и секретные ссылки, маршруты и подтверждаемые операции')
									<input type="radio" bind=access value="manage">
					if error
						<div.outpost-error role="alert" [mt:14px]> error
				<footer.outpost-modal-footer>
					<div.modal-actions>
						<button.outpost-button.quiet type="button" disabled=busy @click=store.close> t('action.cancel')
						<button.outpost-button type="button" disabled=(busy or !name.trim!) @click=create>
							<outpost-icon name=(busy ? 'spinner-gap' : 'key')>
							<span> busy ? t('Создаём…') : t('Создать токен')

	css self
		.token-modal w:min(540px,100%)
		.token-reminder p:12px 13px rd:10px fs:12px lh:1.45
		.access-options miw:0 m:0 p:0 bd:0
		.access-options legend mb:8px c:var(--outpost-muted) fs:13px fw:650
		.access-grid d:grid gtc:repeat(2,minmax(0,1fr)) g:10px
		.access-option d:grid gtc:34px minmax(0,1fr) 18px ai:start g:10px p:12px bd:1px solid var(--outpost-line) rd:11px bgc:var(--outpost-white) cursor:pointer tween:border-color 160ms ease, background-color 160ms ease
		.access-option.selected bc:var(--outpost-brand) bgc:var(--outpost-soft)
		.access-icon s:34px d:grid ja:center rd:9px bgc:var(--outpost-auth-start) c:var(--outpost-brand) fs:16px
		.access-copy strong, .access-copy small d:block
		.access-copy strong c:var(--outpost-text) fs:12px
		.access-copy small mt:4px c:var(--outpost-muted) fs:11px fw:500 lh:1.4
		.access-option input s:17px mt:8px accent-color:var(--outpost-brand)
		.token-label d:flex ai:baseline jc:space-between g:12px mb:8px
		.token-label span c:var(--outpost-text) fs:13px fw:700
		.token-label small c:var(--outpost-muted) fs:11px
		.token-secret d:grid gtc:minmax(0,1fr) 34px ai:center g:8px padding-block:8px padding-inline:14px 8px bd:1px solid var(--outpost-line) rd:11px bgc:var(--outpost-soft)
		.token-secret code min-width:0 c:var(--outpost-navy) font-family:"SFMono-Regular", "SF Mono", Menlo, Monaco, Consolas, "Liberation Mono", monospace; font-variant-ligatures:none fs:13px lh:1.45 white-space:nowrap ofx:auto
		.token-copy s:34px d:grid ja:center p:0 bd:1px solid blue2 rd:9px bgc:var(--outpost-white) c:var(--outpost-brand) cursor:pointer tween:background-color 160ms ease, border-color 160ms ease
		.token-copy@hover bgc:var(--outpost-auth-start) bc:var(--outpost-brand)
		.token-copy > outpost-icon fs:15px
		.token-reminder mt:12px bgc:var(--outpost-auth-start) c:var(--outpost-muted)
		.token-reminder > outpost-icon c:var(--outpost-brand) fs:16px
		.outpost-modal-footer .outpost-button outpost-icon.ph-spinner-gap animation:spin 1s linear infinite
		@media(max-width: 520px)
			.access-grid gtc:1fr
			.token-secret code white-space:normal word-break:break-all