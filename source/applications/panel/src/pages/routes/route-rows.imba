import {t} from '../../locales/i18n.imba'
import {fmt, routeActions, routeIcons, routeMatchers} from '../../context.imba'

const glyphs = {DIRECT: 'arrow-right', PROXY: 'arrows-left-right', BLOCK: 'prohibit'}

tag outpost-action-picker
	value = 'DIRECT'
	change = null
	plain = false
	compact = false
	open = false

	get glyph do glyphs[value] or 'prohibit'

	def toggle
		open = !open

	def close
		open = false

	def choose next
		open = false
		change(next) if change and next != value

	<self .open=open .plain=plain .compact=compact>
		if open
			<global @click.outside=close @keydown.esc=close>
		<button.trigger type="button" .direct=(value == 'DIRECT') .proxy=(value == 'PROXY') .block=(value == 'BLOCK') @click.stop=toggle aria-label=fmt.action(value) title=fmt.action(value) aria-haspopup="menu" aria-expanded=open>
			<outpost-icon.glyph name=glyph>
			<span.dot>
			<span.label> fmt.action(value)
			<outpost-icon.caret name="caret-down">
		if open
			<div.menu role="menu" ease>
				for item in routeActions
					<button.option type="button" role="menuitem" .active=(item.id == value) .direct=(item.id == 'DIRECT') .proxy=(item.id == 'PROXY') .block=(item.id == 'BLOCK') @click.stop=choose(item.id)>
						<outpost-icon.option-glyph name=(glyphs[item.id] or 'prohibit')>
						<span.option-label> t(item.label)
						if item.id == value
							<outpost-icon.selected name="check">

	css self
		d:block pos:relative miw:0
		.trigger w:100% mih:34px d:grid gtc:8px minmax(0, 1fr) 13px ai:center g:7px p:0 9px bd:0 rd:8px ta:start fs:12px fw:750 cur:pointer tween:background-color 150ms ease, color 150ms ease
		.glyph d:none
		.trigger > .label of:hidden text-overflow:ellipsis white-space:nowrap
		.caret fs:13px tween:transform 150ms ease
		&.open .caret transform:rotate(180deg)
		.trigger.direct bgc:var(--outpost-success-soft) c:var(--outpost-success)
		.trigger.proxy bgc:var(--outpost-auth-start) c:var(--outpost-brand)
		.trigger.block bgc:red1 c:red6
		.dot s:7px rd:50% bgc:currentColor
		.menu pos:absolute t:calc(100% + 7px) inset-inline-end:0 zi:30 w:190px p:6px bd:1px solid var(--outpost-line) rd:11px bgc:white bxs:0 14px 34px black/14 ease:180ms cubic-bezier(.22,1,.36,1) o@off:0 y@off:-6px scale@off:.98 transform-origin:top var(--inline-end-side)
		.option w:100% mih:42px d:grid gtc:18px minmax(0, 1fr) 18px ai:center g:9px p:0 10px bd:0 rd:8px bgc:white c:var(--outpost-text) ta:start fs:13px fw:650
		.option bgc@hover:var(--outpost-soft)
		.option.active bgc:var(--outpost-soft)
		.option-label miw:0 white-space:nowrap
		.option-glyph js:center fs:17px
		.selected js:end c:var(--outpost-brand) fs:15px
		.option.direct .option-glyph c:var(--outpost-success)
		.option.proxy .option-glyph c:var(--outpost-brand)
		.option.block .option-glyph c:red6
		&.plain .trigger h:42px bd:1px solid var(--outpost-line) bgc:white c:var(--outpost-text)
		&.plain .trigger bgc@hover:var(--outpost-soft)
		&.plain .trigger.direct .dot c:var(--outpost-success)
		&.plain .trigger.proxy .dot c:var(--outpost-brand)
		&.plain .trigger.block .dot c:red6
		@media(max-width: 680px)
			&.compact .trigger s:34px mih:34px gtc:1fr jai:center g:0 p:0
			&.compact .glyph d:block fs:18px
			&.compact .trigger > .dot d:none
			&.compact .trigger > .label d:none
			&.compact .caret d:none

tag outpost-matcher-picker
	value = 'DOMAIN'
	change = null
	open = false

	get selected
		routeMatchers.find(do(item) item.id == value) or routeMatchers[0]

	def toggle
		open = !open

	def close
		open = false

	def choose next
		open = false
		change(next) if change and next != value

	<self .open=open>
		if open
			<global @click.outside=close @keydown.esc=close>
		<button.trigger type="button" @click.stop=toggle aria-haspopup="listbox" aria-expanded=open>
			<span> t(selected.label)
			<outpost-icon name="caret-down">
		if open
			<div.menu role="listbox" ease>
				for item in routeMatchers
					<button.option type="button" role="option" aria-selected=(item.id == value) .active=(item.id == value) @click.stop=choose(item.id)>
						<div>
							<strong> t(item.label)
							<small> t(item.hint)
						if item.id == value
							<outpost-icon name="check">

	css self
		d:block pos:relative miw:0
		.trigger w:100% h:42px d:grid gtc:minmax(0, 1fr) 14px ai:center g:8px p:0 12px bd:1px solid var(--outpost-line) rd:9px bgc:white c:var(--outpost-text) ta:start fs:13px fw:700 cur:pointer tween:border-color 150ms ease, box-shadow 150ms ease, background-color 150ms ease
		.trigger bd-c@hover:var(--outpost-brand) bgc@hover:var(--outpost-soft)
		.trigger > span of:hidden text-overflow:ellipsis white-space:nowrap
		.trigger > outpost-icon fs:14px c:var(--outpost-muted) tween:transform 150ms ease
		&.open .trigger bd-c:var(--outpost-brand) bxs:0 0 0 2px var(--outpost-auth-start)
		&.open .trigger > outpost-icon transform:rotate(180deg)
		.menu pos:absolute t:calc(100% + 7px) inset-inline-start:0 zi:40 w:230px p:6px bd:1px solid var(--outpost-line) rd:11px bgc:white bxs:0 16px 36px black/15 ease:180ms cubic-bezier(.22,1,.36,1) o@off:0 y@off:-6px scale@off:.98 transform-origin:top var(--inline-start-side)
		.option w:100% mih:48px d:grid gtc:minmax(0, 1fr) 18px ai:center g:10px p:7px 10px bd:0 rd:8px bgc:white c:var(--outpost-text) ta:start cur:pointer
		.option bgc@hover:var(--outpost-soft)
		.option.active bgc:var(--outpost-auth-start)
		.option strong, .option small d:block
		.option strong fs:13px fw:700
		.option small mt:3px c:var(--outpost-muted) fs:10px
		.option > outpost-icon c:var(--outpost-brand) fs:15px

tag outpost-route-create
	store = null
	routes = null
	index = 1
	matcher = 'DOMAIN'
	value = ''
	action = 'DIRECT'
	saving = false
	error = null

	get selected
		routeMatchers.find(do(item) item.id == matcher) or routeMatchers[0]

	get valid?
		value.trim!.length > 0

	def reset
		matcher = 'DOMAIN'
		value = ''
		action = 'DIRECT'
		error = null

	def close
		return if saving
		reset!
		routes.cancel!

	def submit
		return unless valid?
		return if saving
		saving = true
		error = null
		try
			await store.mutate('POST', '/api/v1/routes', {action: action, matcher: matcher, value: value, enabled: true})
			reset!
			routes.created!
		catch issue
			error = issue.message
		finally
			saving = false
			imba.commit!

	<self ease>
		<form @submit.prevent=submit>
			<button.save type="submit" disabled=(saving or !valid?) aria-label=(saving ? t('Сохраняем правило') : t('Сохранить правило'))>
				<outpost-icon name=(saving ? 'spinner-gap' : 'floppy-disk')>
			<span.number>
				index
				<span.mark title=t('Новое правило')>
			<div.field>
				<outpost-icon name=routeIcons[matcher]>
				<input dir="ltr" bind=value placeholder=t(selected.placeholder) aria-label=t(selected.label) autofocus>
			<outpost-matcher-picker value=matcher change=(do(next) matcher = next)>
			<outpost-action-picker value=action change=(do(next) action = next)>
			<button.remove type="button" disabled=saving @click=close aria-label=t('Удалить новое правило')>
				<outpost-icon name="trash">
			if error
				<div.error role="alert">
					<outpost-icon name="warning-circle">
					<span> error

	css self
		position:relative
		z-index:24
		min-height:76px
		display:grid
		grid-template-columns:24px 34px minmax(135px, 1fr) 152px 152px 34px
		align-items:center
		gap:12px
		padding:10px 14px
		border-top:1px solid var(--outpost-line)
		background:var(--outpost-soft)
		box-shadow:inset calc(3px * var(--inline-dir, 1)) 0 0 var(--outpost-brand)
		ease:240ms cubic-bezier(.22,1,.36,1)
		o@off:0
		y@off:-8px
		scale@off:.99
		transform-origin:top center
		.remove, .save s:32px d:grid ja:center p:0 bd:0 rd:8px bgc:transparent cur:pointer tween:background-color 150ms ease, color 150ms ease
		.save w:24px
		.remove c:var(--outpost-muted) fs:16px
		.remove@hover bgc:red1 c:red6
		.number s:32px pos:relative d:grid ja:center bd:1px solid var(--outpost-brand) rd:8px bgc:var(--outpost-auth-start) c:var(--outpost-brand) fs:13px fw:750
		.mark pos:absolute t:-4px inset-inline-end:-4px s:10px bd:2px solid white rd:50% bgc:var(--outpost-brand) bxs:0 2px 6px black/18
		form d:contents
		.field d:grid gtc:24px minmax(0, 1fr) ai:center g:9px miw:0
		.field > outpost-icon c:var(--outpost-navy) fs:21px
		input
			w:100% h:42px p:0 12px bd:1px solid var(--outpost-line) rd:9px bgc:white c:var(--outpost-text) fs:13px ol:none tween:border-color 150ms ease, box-shadow 150ms ease
			@focus border-color:var(--outpost-brand); bxs:0 0 0 2px var(--outpost-auth-start)
		.save
			c:var(--outpost-brand) fs:17px
			@hover bgc:var(--outpost-auth-start)
			@disabled o:.45 cur:not-allowed
		.save outpost-icon.ph-spinner-gap animation:spin 1s linear infinite
		.error gc:3/-1 d:flex ai:flex-start g:7px p:8px 10px bd:1px solid red2 rd:8px bgc:red1 c:red7 fs:12px lh:1.4
		.error outpost-icon fl:0 0 auto mt:1px fs:15px
		.error span miw:0
		@media(max-width: 760px)
			grid-template-columns:22px 32px minmax(0, 1fr) 34px
			g:7px
			p:12px
			.save grid-column:1; grid-row:1 / 4
			.number grid-column:2; grid-row:1 / 4
			.field grid-column:3; grid-row:1
			outpost-matcher-picker grid-column:3; grid-row:2; mt:7px
			outpost-action-picker grid-column:3; grid-row:3; w:152px; mt:7px
			.remove grid-column:4; grid-row:1 / 4
			.error gc:3/-1
		@media(prefers-reduced-motion: reduce)
			ease:1ms linear

tag outpost-route-system
	routes = null
	rules = []
	changed = false

	get action
		rules[0] and rules[0].action or 'DIRECT'

	def change value
		routes.update(rules[0].id, {action: value}) if routes and rules[0]

	<self.system-route .changed=changed>
		<span.pin title=t('Системное правило закреплено')><outpost-icon name="lock-key">
		<span.number>
			'1'
			if changed
				<span.mark title=t('Неопубликованное изменение')>
		<div.rule>
			<outpost-icon name="network">
			<div>
				<strong> t('Локальная сеть')
				<small> t('Системное правило · 3 частных диапазона')
		<span.kind> 'IP / CIDR × 3'
		<outpost-action-picker compact=true value=action change=change>

	css self
		min-height:74px
		position:relative
		z-index:2
		display:grid
		grid-template-columns:24px 34px minmax(135px, 1fr) 152px 152px 34px
		align-items:center
		gap:12px
		padding:0 14px
		border-top:1px solid var(--outpost-line)
		background:var(--outpost-section)
		box-shadow:inset calc(3px * var(--inline-dir, 1)) 0 0 var(--outpost-line)
		&:focus-within z-index:4
		.pin s:24px d:grid ja:center c:var(--outpost-brand) fs:15px
		.number s:32px pos:relative d:grid ja:center bd:1px solid var(--outpost-line) rd:8px bgc:white c:var(--outpost-text) fs:13px fw:700
		&.changed .number bd-c:var(--outpost-brand) bgc:var(--outpost-auth-start) c:var(--outpost-brand)
		.mark pos:absolute t:-4px inset-inline-end:-4px s:10px bd:2px solid white rd:50% bgc:var(--outpost-brand) bxs:0 2px 6px black/18
		.rule miw:0 d:grid gtc:24px minmax(0, 1fr) ai:center g:9px
		.rule > outpost-icon c:var(--outpost-navy) fs:21px
		.rule strong, .rule small d:block
		.rule strong of:hidden c:var(--outpost-navy) fs:14px fw:700 text-overflow:ellipsis white-space:nowrap
		.rule small mt:3px c:var(--outpost-muted) fs:10px
		.kind c:var(--outpost-muted) fs:12px ta:center white-space:nowrap
		@media(max-width: 680px)
			grid-template-columns:22px 32px minmax(0,1fr) 34px
			g:7px
			p:10px 12px
			.pin grid-column:1; grid-row:1
			.number grid-column:2; grid-row:1
			.rule grid-column:3; grid-row:1
			outpost-action-picker grid-column:4; grid-row:1; w:34px; mt:0
			.kind d:none

tag outpost-route-row
	routes = null
	rule = null
	index = 0
	changed = false
	hinting = false
	exception = null
	drag = null
	over = null
	busy = false

	def icon
		return 'infinity' if rule.matcher == 'SUFFIX' and rule.value == '*'
		routeIcons[rule.matcher] or 'globe-hemisphere-west'

	def label
		return t('Всё остальное') if rule.matcher == 'SUFFIX' and rule.value == '*'
		fmt.matcher(rule.matcher)

	def note
		return t('Последнее правило · действие можно изменить') if fixed?
		return t('Системное правило · действие можно изменить') if rule.source == 'system'
		t('Пользовательское правило')

	get fixed?
		rule.matcher == 'SUFFIX' and rule.value == '*'

	<self.route-row .system=rule.locked .changed=changed .hinting=hinting .busy=busy .dragging=(drag == rule.id) .over=(over == rule.id and drag != rule.id) data-reorder-id=rule.id aria-busy=busy>
		<outpost-reorder-handle.handle order=routes.ordering item=rule disabled=(rule.locked or routes.busy?) icon=(rule.locked ? 'lock-key' : 'dots-six-vertical') label=(rule.locked ? t('Системное правило закреплено') : t('Перетащить правило. Стрелки вверх и вниз меняют порядок'))>
		<span.number>
			index + 1
			if changed
				<span.mark title=t('Неопубликованное изменение')>
		<div.rule>
			<outpost-icon name=icon!>
			<div>
				if fixed?
					<strong> t('Всё остальное')
				else
					<strong.technical> rule.value
				<small> note!
			if exception
				<span.marker tabindex="0" aria-describedby="hint-{rule.id}" @mouseenter=(hinting = true) @mouseleave=(hinting = false) @focus=(hinting = true) @blur=(hinting = false)>
					<outpost-icon name="info">
					<span.hint id="hint-{rule.id}" role="tooltip">
						<strong> t('Исключение для {value} · правило {index}', {value: exception.rule.value, index: exception.index + 1})
						<span> t('Проверяется раньше, поэтому применяется действие «{action}».', {action: fmt.action(rule.action).toLowerCase!})
		<span.kind> fixed? ? '' : label!
		<outpost-action-picker compact=true value=rule.action change=(do(value) routes.update(rule.id, {action: value}))>
		if !rule.locked
			<button.remove type="button" disabled=busy @click.stop=routes.drop(rule.id) aria-label=t('Удалить правило')>
				<outpost-icon name=(busy ? 'spinner-gap' : 'trash')>

	css self
		min-height: 74px
		position: relative
		display: grid
		grid-template-columns: 24px 34px minmax(135px, 1fr) 152px 152px 34px
		align-items: center
		gap: 12px
		padding: 0 14px
		border-top: 1px solid var(--outpost-line)
		background: #FFFFFF
		transition: background .16s ease, box-shadow .16s ease, opacity .16s ease
		&.system background:var(--outpost-section); box-shadow:inset calc(3px * var(--inline-dir, 1)) 0 0 var(--outpost-line)
		&:hover z-index: 4
		&:focus-within z-index: 4
		&.hinting z-index: 20
		&.dragging z-index:5; background:#F8FBFF; box-shadow:inset calc(3px * var(--inline-dir, 1)) 0 0 #0B56D9; opacity:.78
		&.over box-shadow: inset 0 2px 0 #0B56D9
		&.busy opacity:.62
		.remove
			width: 32px
			height: 32px
			display: grid
			place-items: center
			padding: 0
			border: 0
			border-radius: 8px
			background: transparent
			color: #8A9AB7
		.remove@disabled cursor:default
		.remove outpost-icon.ph-spinner-gap animation:spin 1s linear infinite
		.number
			width: 32px
			height: 32px
			position: relative
			display: grid
			place-items: center
			border: 1px solid var(--outpost-line)
			border-radius: 8px
			color: #273452
			font-size: 13px
			font-weight: 700
		&.changed .number border-color:var(--outpost-brand); background:var(--outpost-auth-start); color:var(--outpost-brand)
		.mark pos:absolute t:-4px inset-inline-end:-4px s:10px bd:2px solid white rd:50% bgc:var(--outpost-brand) bxs:0 2px 6px black/18
		.rule
			min-width: 0
			display: grid
			grid-template-columns: 24px minmax(0, 1fr) auto
			align-items: center
			gap: 9px
			> outpost-icon color: #17213D; font-size: 21px
			strong, small display: block
			strong
				overflow: hidden
				color: #17213D
				font-size: 14px
				font-weight: 700
				text-overflow: ellipsis
				white-space: nowrap
			small margin-top: 3px; color: #8A94A8; font-size: 10px
		.marker
			width: 20px
			height: 20px
			position: relative
			display: grid
			place-items: center
			border-radius: 50%
			color: #0B56D9
			font-size: 16px
			outline: none
			cursor: default
			.hint
				width: 244px
				position: absolute
				inset-inline-start: -46px
				top: 27px
				z-index: 10
				display: block
				padding: 12px 14px
				border: 1px solid var(--outpost-line)
				border-radius: 9px
				background: #FFFFFF
				box-shadow: 0 10px 28px #14213D24
				color: #42506D
				font-size: 12px
				line-height: 1.45
				opacity: 0
				pointer-events: none
				transform: translateY(-4px)
				transition: .15s ease
				strong display: block; color: #273452; font-size: 12px
				span display: block; margin-top: 5px
			&:hover .hint, &:focus-visible .hint
				opacity: 1
				transform: translateY(0)
		.kind color:#71809D; font-size:12px; text-align:center; white-space:nowrap
		.remove
			font-size: 16px
			@hover background: #FFF0EF; color: #D92D20
		@media(max-width: 680px)
			grid-template-columns:22px 32px minmax(0,1fr) 34px 32px
			&.system grid-template-columns:22px 32px minmax(0,1fr) 34px
			gap: 7px
			padding: 10px 12px
			.handle grid-column:1; grid-row:1
			.number grid-column:2; grid-row:1
			.rule grid-column: 3; grid-row: 1
			outpost-action-picker grid-column:4; grid-row:1; width:34px; margin-top:0
			.remove grid-column:5; grid-row:1
			.kind display: none
			.rule small display: none
