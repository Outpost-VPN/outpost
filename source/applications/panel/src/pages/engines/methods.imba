import {engines, engineRunning} from '@outpost/shared/engines'
import {protocols} from '@outpost/shared/protocols'
import {managedEdge, singletonEngine, methodFields, methodNetworks, methodUsage} from '@outpost/shared/connection-methods'
import {reorder} from '@outpost/shared/reorder'
import {Reorder} from '../../reorder.imba'
import {t} from '../../locales/i18n.imba'

tag outpost-method-list
	store = null
	busy = false
	error = null
	draft = null
	ordering = new Reorder(self)

	get methods do store.data.methods.items
	get busy? do busy
	get ordered
		return methods unless draft
		const items = new Map(methods.map(do(method) [method.id, method]))
		[...draft.map(do(id) items.get(id)).filter(Boolean), ...methods.filter(do(method) !draft.includes(method.id))]

	def edit method = null
		store.selected = method
		store.open('method')

	def working method
		method.enabled and engineRunning(store.data.system.services, method.engine)

	def movable id do !busy and methods.some(do(method) method.id == id)

	def move source, target, after = false
		return unless movable(source)
		draft = reorder(ordered, source, target, after).map do(method) method.id

	def restore ids do draft = null
	def unmount do ordering.end!

	def persist
		return if busy or !draft
		const ids = ordered.map do(method) method.id
		if ids.join('|') == methods.map(do(method) method.id).join('|')
			draft = null
			return
		busy = true
		error = null
		try
			await store.api('POST', '/api/v1/methods/reorder', {ids: ids})
			await store.load!
		catch issue
			error = issue.message
		finally
			draft = null
			busy = false
			imba.commit!

	<self>
		<global @keydown.esc=ordering.cancel @blur=ordering.cancel>
		<header.list-head>
			<div>
				<h2> t('methods.title')
				<p> t('methods.order_hint')
			<button.outpost-button type="button" @click=(do edit!)>
				<outpost-icon name="plus">
				<span> t('methods.add')
		if error
			<p.outpost-error role="alert"> error
		<section.method-list aria-busy=busy>
			for method in ordered
				<article.method-row key=method.id data-reorder-id=method.id .dragging=(ordering.drag == method.id) .over=(ordering.over == method.id and ordering.drag != method.id)>
					<outpost-reorder-handle order=ordering item=method disabled=busy>
					<div.identity>
						<div.heading>
							<h3> method.name
							<span.state .working=working(method) title=(method.enabled ? t('methods.network_hint') : t('methods.disabled'))> t(working(method) ? 'system.active' : 'methods.not_working')
							if method.protocol == 'sudoku'
								<span.experimental-badge title=t('methods.sudoku_warning')>
									<outpost-icon name="warning">
									<span> t('methods.experimental_badge')
						<p> "{protocols[method.protocol].name} · {engines[method.engine].name}"
					<div.endpoint>
						<strong.technical> "{methodNetworks(method).join('/').toUpperCase!} {method.settings.port}"
						if method.settings.hopPorts
							<code> "hop {method.settings.hopPorts}"
						if method.settings.path
							<code> method.settings.path
						if method.settings.obfs and method.settings.obfs != 'none'
							<code> "obfs: {method.settings.obfs}"
						if method.settings.tlsWrapper and method.settings.tlsWrapper != 'none'
							<code> method.settings.tlsWrapper
						if method.protocol == 'sudoku' and method.settings.sudokuTable
							<code> "{method.settings.sudokuTable} · {method.settings.sudokuHttpMode or 'legacy'}"
						if method.settings.awgProfile == 'unique'
							<code> t('methods.awg_unique')
						if method.settings.fragment
							<code> "fragment"
					<outpost-method-usage method=method>
					<button.icon-button.configure type="button" @click=(do edit(method)) aria-label="{t('methods.edit')}: {method.name}" title=t('methods.edit')><outpost-icon name="gear-six">
			unless methods.length
				<p.empty> t('methods.empty')
		<p.note>
			<outpost-icon name="info">
			<span> t('methods.subscription_hint')

	css self
		d:block
		.list-head d:flex ai:center jc:space-between g:20px mb:18px
		.list-head h2 fs:19px c:var(--outpost-navy)
		.list-head p mt:5px fs:13px c:var(--outpost-muted)
		.method-list bd:1px solid var(--outpost-line) rd:12px bgc:white of:hidden
		.method-row d:grid gtc:28px minmax(190px,1fr) minmax(100px,.55fr) minmax(220px,1.2fr) 36px g:18px ai:center p:20px
		.method-row + .method-row border-top:1px solid var(--outpost-line)
		.method-row.dragging bgc:var(--outpost-soft) box-shadow:inset calc(3px * var(--inline-dir, 1)) 0 0 var(--outpost-brand) o:.8
		.method-row.over bxs:inset 0 2px 0 var(--outpost-brand)
		.heading d:flex ai:center flex-wrap:wrap g:5px 10px
		h3 c:var(--outpost-navy) fs:15px fw:700
		.identity p mt:5px fs:12px c:var(--outpost-muted)
		.endpoint strong, .endpoint code d:block fs:12px
		.endpoint code mt:5px c:var(--outpost-muted) overflow-wrap:anywhere
		.state fs:11px fw:600 c:var(--outpost-danger) white-space:nowrap
		.state.working c:var(--outpost-success)
		.experimental-badge d:inline-flex ai:center g:4px h:21px padding-inline:7px bd:1px solid color-mix(in srgb, var(--outpost-warning) 35%, var(--outpost-warning-soft)) rd:full bgc:var(--outpost-warning-soft) c:color-mix(in srgb, var(--outpost-warning) 60%, var(--outpost-navy)) fs:11px fw:650 lh:1 white-space:nowrap
		.experimental-badge outpost-icon fs:12px c:var(--outpost-warning)
		.note d:flex ai:flex-start g:8px mt:14px fs:12px lh:1.5 c:var(--outpost-muted)
		.empty p:30px c:var(--outpost-muted)
		@media(max-width: 1100px)
			.method-row gtc:28px minmax(0,1fr) minmax(100px,.5fr) 36px g:12px
			outpost-method-usage gc:2 / -1 gr:2
			.configure gc:4 gr:1
		@media(max-width: 760px)
			.method-row gtc:28px minmax(0,1fr) 36px
			.endpoint gc:2 gr:2
			outpost-method-usage gc:2 / -1 gr:3
			.configure gc:3 gr:1
			.list-head ai:flex-start fld:column


const methodOptions = {
	fingerprint: ['chrome', 'firefox', 'safari', 'none'].map do(id) {id: id, label: id, ltr: true}
	obfs: [
		{id: 'none', label: 'methods.obfs_none'}
		{id: 'salamander', label: 'Salamander', ltr: true}
		{id: 'gecko', label: 'Gecko (QUIC fragments)', ltr: true}
	]
	awgProfile: [
		{id: 'legacy', label: 'methods.awg_legacy'}
		{id: 'unique', label: 'methods.awg_unique'}
	]
	congestionController: [
		{id: 'bbr', label: 'BBR', ltr: true}
		{id: 'cubic', label: 'CUBIC', ltr: true}
	]
	tlsWrapper: [
		{id: 'none', label: 'methods.tls_wrapper_none'}
		{id: 'shadowtls', label: 'ShadowTLS v3', ltr: true}
		{id: 'restls', label: 'ResTLS', ltr: true}
		{id: 'jls', label: 'JLS', ltr: true}
	]
	sudokuTable: ['prefer_ascii', 'prefer_entropy', 'up_ascii_down_entropy', 'up_entropy_down_ascii'].map do(id) {id: id, label: id, ltr: true}
	sudokuHttpMode: ['legacy', 'stream', 'poll', 'auto', 'ws'].map do(id) {id: id, label: id, ltr: true}
	mieruTransport: ['TCP', 'UDP'].map do(id) {id: id, label: id, ltr: true}
}

global css .method-modal outpost-settings-select .menu
	miw:100%

tag outpost-method-editor
	store = null
	draft = null
	busy = false
	error = null

	def setup
		const method = store.selected
		if method
			draft = window.structuredClone(method)
			normalize!
		else
			const items = store.data.methods.items
			const hasFree = do(id)
				(store.data.methods.capabilities[id] or []).some do(protocol)
					!items.some do(method) method.engine == id and (singletonEngine(id) or (id == 'xray' and method.protocol == protocol))
			const available = installed.find do(engine) !singletonEngine(engine.id) and hasFree(engine.id)
			const emptyAmnezia = installed.find do(engine) engine.id == 'amneziawg' and !items.some(do(method) method.engine == 'amneziawg')
			const engine = available..id or emptyAmnezia..id or installed[0]..id or 'hysteria'
			draft = {engine: engine, protocol: '', name: '', enabled: true, settings: {port: 1443}}
			choose!

	def normalize
		return unless draft and draft.protocol
		const meta = methodFields(draft.protocol, draft.engine)
		draft.settings.obfs = 'none' if meta.obfs and !draft.settings.obfs
		draft.settings.awgProfile = 'legacy' if meta.awgProfile and !draft.settings.awgProfile
		draft.settings.congestionController = 'bbr' if meta.quic and !draft.settings.congestionController
		draft.settings.tlsWrapper = 'none' if meta.tlsWrapper and !draft.settings.tlsWrapper
		if meta.sudoku
			draft.settings.sudokuTable = 'prefer_ascii' unless draft.settings.sudokuTable
			draft.settings.sudokuHttpMode = 'legacy' unless draft.settings.sudokuHttpMode
		draft.settings.mieruTransport = 'TCP' if meta.mieru and !draft.settings.mieruTransport

	get installed
		store.data.system.versions.filter(do(version) version.installed_version).map do(version) {id: version.engine, name: engines[version.engine].name}

	get editing? do !!store.selected
	get edge? do draft and managedEdge(draft)
	get fields do draft ? methodFields(draft.protocol, draft.engine) : {}
	get path? do !!fields.path
	get fingerprint? do !!fields.fingerprint
	get obfs? do !!fields.obfs
	get masquerade? do !!fields.masquerade and (!draft.settings.obfs or draft.settings.obfs == 'none')
	get hop? do !!fields.hopPorts
	get awg? do !!fields.awgProfile
	get fragment? do !!fields.fragment
	get quic? do !!fields.quic
	get wrapper? do !!fields.tlsWrapper
	get sudoku? do !!fields.sudoku
	get mieru? do !!fields.mieru
	get transportFields? do !!(path? or fingerprint? or obfs? or masquerade? or hop? or awg? or fragment? or quic? or wrapper? or sudoku? or mieru?)

	get engineItems
		installed.map do(engine) {id: engine.id, label: engine.name}

	get protocolItems
		choices.map do(protocol) {id: protocol, label: protocols[protocol].name}

	get choices
		return [] unless draft
		const items = store.data.methods.items
		(store.data.methods.capabilities[draft.engine] or []).filter do(protocol)
			return true if editing?
			!items.some do(method) method.engine == draft.engine and (singletonEngine(draft.engine) or (draft.engine == 'xray' and method.protocol == protocol))

	def choose
		draft.protocol = choices[0] or '' unless choices.includes(draft.protocol)
		defaults!

	def defaults
		return unless draft.protocol
		draft.settings = window.structuredClone(store.data.methods.defaults[draft.engine][draft.protocol])
		draft.name = "{protocols[draft.protocol].name} · {engines[draft.engine].name}"
		normalize!

	def save
		return if busy or !draft.protocol
		busy = true
		store.hold = true
		error = null
		try
			const settings = {...draft.settings, port: Number(draft.settings.port)}
			if !settings.obfs or settings.obfs == 'none'
				delete settings.obfs unless obfs?
			if settings.masqueradeUrl == '' or !fields.masquerade or (settings.obfs and settings.obfs != 'none')
				delete settings.masqueradeUrl
			if typeof settings.hopPorts == 'string'
				settings.hopPorts = settings.hopPorts.trim!
			if !settings.hopPorts or !hop?
				delete settings.hopPorts
				delete settings.minHopInterval
				delete settings.maxHopInterval
			else
				if settings.minHopInterval === '' or settings.minHopInterval == null
					delete settings.minHopInterval
				else
					settings.minHopInterval = Number(settings.minHopInterval)
				if settings.maxHopInterval === '' or settings.maxHopInterval == null
					delete settings.maxHopInterval
				else
					settings.maxHopInterval = Number(settings.maxHopInterval)
			delete settings.awgProfile unless awg?
			delete settings.fragment unless fragment?
			if !quic?
				delete settings.quic
				delete settings.congestionController
			else if !settings.quic
				delete settings.congestionController
			if !wrapper?
				delete settings.tlsWrapper
				delete settings.wrapperDest
			else if !settings.tlsWrapper or settings.tlsWrapper == 'none'
				delete settings.wrapperDest
			else if settings.wrapperDest
				settings.wrapperDest = settings.wrapperDest.trim!
			if !sudoku?
				delete settings.sudokuTable
				delete settings.sudokuHttpMode
			delete settings.mieruTransport unless mieru?
			const payload = {engine: draft.engine, protocol: draft.protocol, name: draft.name, enabled: draft.enabled, settings: settings}
			const path = editing? ? "/api/v1/methods/{draft.id}" : '/api/v1/methods'
			await store.api(editing? ? 'PATCH' : 'POST', path, payload)
			await store.load!
			store.hold = false
			store.close!
		catch issue
			error = issue.message
		finally
			store.hold = false
			busy = false
			imba.commit!

	def remove
		return if busy or !editing?
		return unless window.confirm(t('methods.delete_confirm', {name: draft.name}))
		busy = true
		store.hold = true
		error = null
		try
			await store.api('DELETE', "/api/v1/methods/{draft.id}")
			await store.load!
			store.hold = false
			store.close!
		catch issue
			error = issue.message
		finally
			store.hold = false
			busy = false
			imba.commit!

	<self.outpost-modal-backdrop role="dialog" aria-modal="true" aria-label=(editing? ? t('methods.edit') : t('methods.add')) @click.self=store.close>
		<section.outpost-modal.method-modal>
			<header.outpost-modal-header>
				<span.outpost-modal-mark><outpost-icon name=(editing? ? 'sliders-horizontal' : 'plugs-connected')>
				<div>
					<h2> editing? ? t('methods.edit') : t('methods.add')
					<p> (editing? and draft and draft.protocol) ? "{protocols[draft.protocol].name} · {engines[draft.engine].name}" : t('methods.page_hint')
				<button.outpost-modal-close type="button" disabled=busy @click=store.close aria-label=t('action.close')><outpost-icon name="x">
			if draft
				<div.outpost-modal-body>
					if error
						<p.outpost-error role="alert"> error
					<div.fields>
						<div.pair>
							<div.field>
								<span.field-label> t('methods.engine')
								<outpost-settings-select label=t('methods.engine') value=draft.engine items=engineItems disabled=editing? change=(do(value) draft.engine = value; choose!; imba.commit!)>
							<div.field>
								<span.field-label> t('methods.protocol')
								<outpost-settings-select label=t('methods.protocol') value=draft.protocol items=protocolItems disabled=(editing? or !choices.length) change=(do(value) draft.protocol = value; defaults!; imba.commit!)>
						unless draft.protocol
							<p.field-hint> t('methods.no_choices')
						if draft.protocol
							if sudoku?
								<div.method-warning role="note">
									<outpost-icon name="warning">
									<div>
										<strong> t('methods.sudoku_warning_title')
										<p> t('methods.sudoku_warning')
							<div.name-port>
								<label.field>
									<span.field-label> t('methods.name')
									<input bind=draft.name maxlength="80" required>
								<label.field>
									<span.field-label> t('methods.port')
									<input type="number" dir="ltr" bind=draft.settings.port min="1" max="65535" disabled=edge?>
							if edge?
								<p.field-hint> t('methods.edge_hint')
							if transportFields?
								<section.method-section>
									if path?
										<label.field>
											<span.field-label> draft.protocol == 'grpc' ? t('methods.grpc_service') : t('methods.http_path')
											<input dir="ltr" bind=draft.settings.path disabled=edge?>
									if fingerprint?
										<div.field>
											<span.field-label> t('methods.fingerprint')
											<outpost-settings-select label=t('methods.fingerprint') value=draft.settings.fingerprint items=methodOptions.fingerprint change=(do(value) draft.settings.fingerprint = value; imba.commit!)>
									if obfs?
										<div.field-group>
											<div.field>
												<span.field-label> t('methods.obfs')
												<outpost-settings-select label=t('methods.obfs') value=draft.settings.obfs items=methodOptions.obfs change=(do(value) draft.settings.obfs = value; imba.commit!)>
											<p.field-hint> t('methods.obfs_hint')
									if masquerade?
										<div.field-group>
											<label.field>
												<span.field-label> t('methods.masquerade_url')
												<input dir="ltr" bind=draft.settings.masqueradeUrl placeholder="local | https://example.com/">
											<p.field-hint> t('methods.masquerade_hint')
									if hop?
										<div.field-group>
											<label.field>
												<span.field-label> t('methods.hop_ports')
												<input dir="ltr" bind=draft.settings.hopPorts placeholder="20000-29999">
											if draft.settings.hopPorts and String(draft.settings.hopPorts).trim!
												<div.pair>
													<label.field>
														<span.field-label> t('methods.hop_interval_min')
														<input type="number" dir="ltr" bind=draft.settings.minHopInterval min="5" max="300" placeholder="30">
													<label.field>
														<span.field-label> t('methods.hop_interval_max')
														<input type="number" dir="ltr" bind=draft.settings.maxHopInterval min="5" max="600" placeholder="60">
											<p.field-hint> t('methods.hop_hint')
									if awg?
										<div.field-group>
											<div.field>
												<span.field-label> t('methods.awg_profile')
												<outpost-settings-select label=t('methods.awg_profile') value=draft.settings.awgProfile items=methodOptions.awgProfile change=(do(value) draft.settings.awgProfile = value; imba.commit!)>
											<p.field-hint> t('methods.awg_profile_hint')
									if fragment?
										<div.field-group>
											<label.toggle-row>
												<span.toggle-copy> t('methods.fragment')
												<span.switch>
													<input type="checkbox" bind=draft.settings.fragment>
													<span.track aria-hidden="true">
														<span.thumb>
											<p.field-hint> t('methods.fragment_hint')
									if quic?
										<div.field-group>
											<label.toggle-row>
												<span.toggle-copy> t('methods.quic')
												<span.switch>
													<input type="checkbox" bind=draft.settings.quic>
													<span.track aria-hidden="true">
														<span.thumb>
											if draft.settings.quic
												<div.field>
													<span.field-label> t('methods.congestion')
													<outpost-settings-select label=t('methods.congestion') value=draft.settings.congestionController items=methodOptions.congestionController change=(do(value) draft.settings.congestionController = value; imba.commit!)>
											<p.field-hint> t('methods.quic_hint')
									if wrapper?
										<div.field-group>
											<div.field>
												<span.field-label> t('methods.tls_wrapper')
												<outpost-settings-select label=t('methods.tls_wrapper') value=draft.settings.tlsWrapper items=methodOptions.tlsWrapper change=(do(value) draft.settings.tlsWrapper = value; imba.commit!)>
											if draft.settings.tlsWrapper and draft.settings.tlsWrapper != 'none'
												<label.field>
													<span.field-label> t('methods.wrapper_dest')
													<input dir="ltr" bind=draft.settings.wrapperDest placeholder="www.cloudflare.com">
											<p.field-hint> t('methods.tls_wrapper_hint')
									if sudoku?
										<div.pair>
											<div.field>
												<span.field-label> t('methods.sudoku_table')
												<outpost-settings-select label=t('methods.sudoku_table') value=draft.settings.sudokuTable items=methodOptions.sudokuTable change=(do(value) draft.settings.sudokuTable = value; imba.commit!)>
											<div.field>
												<span.field-label> t('methods.sudoku_http_mode')
												<outpost-settings-select label=t('methods.sudoku_http_mode') value=draft.settings.sudokuHttpMode items=methodOptions.sudokuHttpMode change=(do(value) draft.settings.sudokuHttpMode = value; imba.commit!)>
									if mieru?
										<div.field-group>
											<div.field>
												<span.field-label> t('methods.mieru_transport')
												<outpost-settings-select label=t('methods.mieru_transport') value=draft.settings.mieruTransport items=methodOptions.mieruTransport change=(do(value) draft.settings.mieruTransport = value; imba.commit!)>
											<p.field-hint> t('methods.mieru_hint')
							<label.toggle-row>
								<span.toggle-copy> t('methods.enabled_label')
								<span.switch>
									<input type="checkbox" bind=draft.enabled>
									<span.track aria-hidden="true">
										<span.thumb>
							<div.method-meta>
								<outpost-method-usage method=draft>
								<p.field-hint> t('methods.credentials_hint')
								<p.field-hint> draft.engine == 'amneziawg' ? t('methods.peer_hint') : t('methods.apply_hint')
				<footer.outpost-modal-footer>
					<div.modal-actions>
						if editing?
							<button.outpost-button.quiet.archive-action type="button" disabled=busy @click=remove>
								<outpost-icon name="trash">
								<span> t('methods.delete')
						<button.outpost-button.quiet type="button" disabled=busy @click=store.close> t('action.cancel')
						<button.outpost-button type="button" disabled=(busy or !draft.protocol) @click=save> t('action.save')

	css self
		.method-modal w:min(580px,100%)
		.fields d:grid g:16px
		.fields > .outpost-error m:0
		.outpost-error mb:16px
		.pair d:grid gtc:repeat(2,minmax(0,1fr)) g:12px
		.name-port d:grid gtc:minmax(0,1fr) 128px g:12px
		.field d:grid g:6px miw:0
		.field-group d:grid g:8px miw:0
		.field-label fs:12px fw:650 c:var(--outpost-muted) lh:1.3
		.field input w:100% h:42px box-sizing:border-box padding-block:0 padding-inline:12px bd:1px solid var(--outpost-line) rd:9px ol:none bgc:var(--outpost-white) c:var(--outpost-text) fs:13px fw:550 tween:border-color 150ms ease, box-shadow 150ms ease, background-color 150ms ease
		.field input bc@hover:var(--outpost-brand)
		.field input bc@focus:var(--outpost-brand) bxs@focus:0 0 0 2px var(--outpost-auth-start)
		.field input@disabled o:.62 cursor:default bc@hover:var(--outpost-line)
		.field-hint fs:12px c:var(--outpost-muted) lh:1.5
		.method-section d:grid g:14px pt:16px border-top:1px solid var(--outpost-line)
		.toggle-row d:flex ai:center jc:space-between g:14px mih:44px padding-block:9px padding-inline:12px bd:1px solid var(--outpost-line) rd:9px bgc:var(--outpost-white) cursor:pointer tween:border-color 150ms ease, background-color 150ms ease
		.toggle-row bc@hover:var(--outpost-brand) bgc@hover:var(--outpost-soft)
		.toggle-copy fs:13px fw:550 c:var(--outpost-text) lh:1.35
		.switch
			pos:relative d:inline-flex fl:0 0 auto w:40px h:22px
			input
				pos:absolute inset-block:0 inset-inline:0 w:100% h:100% m:0 o:0 zi:1 cursor:pointer
				&:checked + .track
					bgc:var(--outpost-brand) bc:var(--outpost-brand)
					.thumb transform:translateX(calc(18px * var(--inline-dir, 1)))
				&:focus-visible + .track
					bc:var(--outpost-brand) bxs:0 0 0 3px var(--outpost-auth-start)
				&:disabled
					cursor:default
					& + .track o:.6
			.track
				w:100% h:100% d:flex ai:center p:2px bd:1px solid var(--outpost-line) rd:full bgc:color-mix(in srgb, var(--outpost-muted) 18%, var(--outpost-white)) tween:background-color 150ms ease, border-color 150ms ease, box-shadow 150ms ease
			.thumb
				s:16px rd:full bgc:var(--outpost-white) bxs:0 1px 3px black/18 tween:transform 160ms cubic-bezier(.22,1,.36,1)
		.method-warning d:grid gtc:18px minmax(0,1fr) ai:start g:10px padding-block:12px padding-inline:14px bd:1px solid color-mix(in srgb, var(--outpost-warning) 35%, var(--outpost-warning-soft)) rd:10px bgc:var(--outpost-warning-soft) c:var(--outpost-text)
		.method-warning outpost-icon mt:2px fs:17px c:var(--outpost-warning)
		.method-warning strong d:block fs:13px fw:700 lh:1.4 c:color-mix(in srgb, var(--outpost-warning) 60%, var(--outpost-navy))
		.method-warning p mt:4px fs:12px lh:1.5 c:var(--outpost-text)
		.method-meta d:grid g:8px p:14px 16px bd:1px solid var(--outpost-line) rd:11px bgc:var(--outpost-soft)
		.archive-action margin-inline-end:auto c:var(--outpost-danger)
		@media(max-width: 520px)
			.name-port gtc:1fr
			.pair gtc:1fr

tag outpost-method-usage
	method = null

	get usage do methodUsage(method)
	get details
		const notes = [t('methods.routing_profile', {clients: usage.clients.join(' / ')})]
		notes.push(t('methods.routing_links')) if usage.profiles.some(do(profile) profile.routing == 'client')
		for profile in usage.standalone
			notes.push(t('methods.routing_native', {client: profile.minimumCore or profile.client}))
		notes.join('\n\n')

	<self>
		<outpost-icon name="devices">
		<span.technical> usage.clients.join(' · ')
		<span.hint tabindex="0" title=details aria-label=details><outpost-icon name="info">

	css self
		d:flex ai:baseline g:6px fs:12px lh:1.5 c:var(--outpost-text)
		outpost-icon fs:13px fl:0 0 auto
		.hint c:var(--outpost-muted) cursor:default
