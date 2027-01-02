import {avatarUrl} from './context.imba'
import {t} from './locales/i18n.imba'

global css html
	$blue: #0B56D9
	$blue-dark: #0849BA
	$navy: #0A1430
	$text: #17213D
	$muted: #69748D
	$line: #D9E3F0
	$soft: #F6F9FE
	$green: #159447
	$green-soft: #E9F8ED
	$orange: #E97400
	$orange-soft: #FFF8F1
	$red: #D92D20
	--outpost-brand: $blue
	--outpost-brand-dark: $blue-dark
	--outpost-brand-soft: blue0
	--outpost-navy: $navy
	--outpost-text: $text
	--outpost-muted: $muted
	--outpost-line: $line
	--outpost-soft: $soft
	--outpost-section: $soft
	--outpost-success: $green
	--outpost-success-soft: $green-soft
	--outpost-warning: $orange
	--outpost-warning-soft: $orange-soft
	--outpost-danger: $red
	--outpost-auth-start: blue1
	--outpost-auth-end: blue2
	--outpost-white: hsl(0deg, 0%, 100%)
	--inline-dir: 1
	--inline-start-side: left
	--inline-end-side: right

	box-sizing: border-box
	min-height: 100%
	color-scheme: light
	background: #FFFFFF
	color: $text
	ff: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif
	-webkit-font-smoothing: antialiased

	*, *:before, *:after box-sizing: inherit

	body
		margin: 0
		min-height: 100vh
		background: #FFFFFF

	&[dir="rtl"]
		--inline-dir: -1
		--inline-start-side: right
		--inline-end-side: left

	&[dir="rtl"] body
		direction: rtl

	&[dir="rtl"] code, &[dir="rtl"] pre, &[dir="rtl"] samp, &[dir="rtl"] kbd, &[dir="rtl"] input[type="url"], &[dir="rtl"] .mono, &[dir="rtl"] .technical, &[dir="rtl"] .cm-editor
		direction: ltr
		unicode-bidi: isolate

	&[dir="rtl"] code, &[dir="rtl"] .mono, &[dir="rtl"] .technical
		text-align: right

	&[dir="rtl"] pre, &[dir="rtl"] .cm-editor, &[dir="rtl"] input[type="url"], &[dir="rtl"] input.technical
		text-align: left

	&[dir="rtl"] outpost-home-traffic .chart-dates span, &[dir="rtl"] outpost-home-traffic .chart-scale span
		direction: rtl

	&[dir="rtl"] .ph-arrow-right, &[dir="rtl"] .ph-arrow-left, &[dir="rtl"] .ph-caret-right, &[dir="rtl"] .ph-caret-left, &[dir="rtl"] .ph-arrow-square-out
		transform: scaleX(-1)

	button, input, select, textarea
		font: inherit

	button
		cursor: pointer
		@disabled
			cursor: default
			opacity: .55

	h1, h2, h3, p
		margin: 0

	a
		color: inherit
		text-decoration: none

	.icon-button
		s:36px d:inline-grid ja:center p:0 bd:1px solid var(--outpost-line) rd:9px bgc:var(--outpost-white) c:var(--outpost-muted) fs:18px lh:1 cursor:pointer
		outpost-icon s:20px d:inline-grid ja:center lh:1
		&:not(:disabled)@hover bgc:var(--outpost-soft) c:var(--outpost-brand)
		@disabled cursor:default bgc:var(--outpost-white) tween:none
		&.small s:28px rd:7px fs:15px
		&.small outpost-icon s:18px

	.outpost-button
		height: 48px
		display: inline-flex
		align-items: center
		justify-content: center
		gap: 10px
		padding: 0 24px
		border: 1px solid transparent
		border-radius: 10px
		background: $blue
		color: var(--outpost-white)
		font-size: 16px
		font-weight: 650
		transition: .18s ease
		&:not(:disabled)@hover background: $blue-dark

		&.secondary
			background: #FFFFFF
			color: $blue
			border-color: #B8D0F9
			&:not(:disabled)@hover background: #F3F7FE

		&.danger
			background: #FFFFFF
			color: $red
			border-color: #F4BCB8

		&.quiet
			background: transparent
			color: $muted
			border-color: transparent

		&.small
			height: 38px
			padding: 0 16px
			font-size: 14px

		&.header-action
			margin-top: 22px
			> outpost-icon
				transform: translateY(1px)
			> span
				line-height: 1
			@media(max-width: 620px)
				width: 42px
				padding: 0
				span display: none

	.outpost-field
		display: grid
		gap: 8px
		color: $muted
		font-size: 13px
		font-weight: 650

		input, select, textarea
			width: 100%
			min-height: 46px
			border: 1px solid $line
			border-radius: 10px
			padding: 11px 13px
			outline: none
			background: #FFFFFF
			color: $text
			@focus border-color: $blue

	.outpost-card
		border: 1px solid $line
		border-radius: 14px
		background: #FFFFFF

	.outpost-inline-note
		display: grid
		grid-template-columns: 18px minmax(0, 1fr)
		align-items: center
		gap: 10px

		> outpost-icon, > i
			width: 18px
			height: 18px
			display: grid
			place-items: center
			line-height: 1
			transform: translateY(1px)

	.outpost-status
		display: inline-flex
		align-items: center
		gap: 8px
		color: $green
		font-size: 15px

		&:before
			content: ''
			width: 8px
			height: 8px
			border-radius: 50%
			background: currentColor

		&.pending color: $orange
		&.revoked color: $muted

	.outpost-modal-backdrop
		pos: fixed
		inset-block: 0
		inset-inline: 0
		z-index: 210
		display: grid
		place-items: center
		padding: 24px
		background: black/28
		backdrop-filter: blur(5px)

		&.animated
			opacity: 0
			transition: opacity 180ms ease-out

			.outpost-modal
				transform: translateY(12px) scale(.985)
				transition: transform 220ms cubic-bezier(.22,1,.36,1)

			&.visible
				opacity: 1
				.outpost-modal transform: none

	.outpost-modal
		width: min(520px, 100%)
		max-height: calc(100vh - 48px)
		display: flex
		flex-direction: column
		overflow: hidden
		padding: 0
		border-radius: 16px
		background: var(--outpost-white)
		color: $text
		box-shadow: 0 24px 80px black/18

		.outpost-modal-header
			display: grid
			grid-template-columns: 46px minmax(0, 1fr) 36px
			align-items: center
			gap: 13px
			padding: 20px 22px
			background: color-mix(in srgb,var(--outpost-brand) 7%,white)

			h2
				font-size: 23px
				line-height: 1.2

			p
				margin-top: 2px
				color: $muted
				font-size: 12px
				line-height: 1.35

		.outpost-modal-mark
			width: 46px
			height: 46px
			display: grid
			place-items: center
			border-radius: 13px
			background: $blue
			color: white
			font-size: 22px
			box-shadow: 0 8px 22px blue6/18

			&.success
				background: $green
				box-shadow: 0 8px 22px green6/18

			&.danger
				background: $red
				box-shadow: 0 8px 22px red6/18

		.outpost-modal-close
			width: 36px
			height: 36px
			display: grid
			place-items: center
			padding: 0
			border: 0
			border-radius: 9px
			outline: none
			background: transparent
			color: $muted
			font-size: 18px
			@hover
				background: var(--outpost-white)
				color: $blue
			@focus-visible color: $blue

		.outpost-modal-body
			min-height: 0
			overflow-y: auto
			padding: 24px 28px 26px
			background: var(--outpost-white)

			> p
				color: $muted
				font-size: 14px
				line-height: 1.5

		.modal-form
			display: grid
			gap: 18px
			margin-top: 0

		.modal-actions
			display: flex
			justify-content: flex-end
			gap: 10px

		.outpost-modal-footer
			padding: 16px 22px
			background: color-mix(in srgb,var(--outpost-brand) 7%,white)

	@media(prefers-reduced-motion: reduce)
		.outpost-modal-backdrop.animated, .outpost-modal-backdrop.animated .outpost-modal
			transition: none

	.outpost-error
		padding: 12px 14px
		border: 1px solid #F8C8C4
		border-radius: 10px
		background: #FFF5F4
		color: $red
		font-size: 14px

	@media(max-width: 760px)
		.outpost-modal-backdrop
			align-items: end
			padding: 0
		.outpost-modal
			width: 100%
			max-height: 92vh
			border-radius: 18px 18px 0 0

			.outpost-modal-header
				grid-template-columns: 42px minmax(0, 1fr) 36px
				gap: 11px
				padding: 18px 20px
				h2 font-size: 21px

			.outpost-modal-mark
				width: 42px
				height: 42px

			.outpost-modal-body padding: 22px 20px
			.outpost-modal-footer
				padding: 16px 20px calc(16px + env(safe-area-inset-bottom))
				.modal-actions flex-wrap: wrap
				.outpost-button padding: 0 14px

tag outpost-avatar
	value = 'avatar-person'
	size = '48'

	<self style="--avatar-size:{size}px" aria-hidden="true">
		<img src=avatarUrl(value) alt="">

	css self
		s:var(--avatar-size) d:grid jai:center fl:0 0 var(--avatar-size) of:hidden rd:full bgc:var(--outpost-brand-soft)
		img s:100% d:block object-fit:cover

tag outpost-settings-select
	value = ''
	label = ''
	items = []
	change = null
	searchable = false
	disabled = false
	open = false
	above = false
	query = ''
	placeholder = 'Найти'

	get selected
		items.find(do(item) item.id == value) or items[0] or {id: '', label: '—'}

	get visible
		const term = query.trim!.toLowerCase!
		return items unless term
		items.filter do(item) "{t(item.label)} {item.id}".toLowerCase!.includes(term)

	def toggle
		return if disabled
		open = !open
		query = ''
		if open
			above = false
			imba.commit!
			window.requestAnimationFrame do
				align!
				if searchable
					const input = self.querySelector('.search input')
					input.focus! if input

	def align
		return unless open
		const trigger = self.querySelector('.trigger')
		const menu = self.querySelector('.menu')
		return unless trigger and menu
		const rect = trigger.getBoundingClientRect!
		const container = self.closest('.outpost-modal-body')
		const bounds = container ? container.getBoundingClientRect! : null
		const bottomBound = bounds ? Math.min(window.innerHeight, bounds.bottom) : window.innerHeight
		const topBound = bounds ? Math.max(0, bounds.top) : 0
		const room = bottomBound - rect.bottom
		const topRoom = rect.top - topBound
		above = room < menu.offsetHeight + 12 and topRoom > room
		imba.commit!

	def close
		open = false
		query = ''

	def choose item
		close!
		change(item.id) if change and item.id != value

	def search
		imba.commit!
		window.requestAnimationFrame do align!

	<self .open=open .above=above>
		if open
			<global @click.outside=close @keydown.esc=close @resize=align>
		<button.trigger type="button" disabled=disabled @click.stop=toggle aria-label=(label or t(selected.label)) aria-haspopup="listbox" aria-expanded=open>
			<span dir=(selected.ltr ? 'ltr' : null)> t(selected.label)
			<outpost-icon name="caret-down">
		if open
			<div.menu role="listbox" ease>
				if searchable
					<label.search>
						<outpost-icon name="magnifying-glass">
						<input type="search" bind=query @input=search dir="auto" placeholder=t(placeholder) aria-label=t(placeholder) @click.stop>
				<div.options>
					if visible.length
						for item in visible
							<button.option type="button" role="option" aria-selected=(item.id == value) .active=(item.id == value) @click.stop=(do choose(item))>
								<span dir=(item.ltr ? 'ltr' : null)> t(item.label)
								if item.id == value
									<outpost-icon name="check">
					else
						<p.empty> t('Ничего не найдено')

	css self
		d:block pos:relative miw:0
		&.open zi:90
		.trigger w:100% h:42px box-sizing:border-box d:grid gtc:minmax(0, 1fr) 14px ai:center g:8px p:0 12px bd:1px solid var(--outpost-line) rd:9px bgc:var(--outpost-white) c:var(--outpost-text) ta:start fs:13px fw:550 cursor:pointer tween:border-color 150ms ease, box-shadow 150ms ease, background-color 150ms ease
		.trigger bc@hover:var(--outpost-brand) bgc@hover:var(--outpost-soft)
		.trigger@disabled cursor:default o:.62
		.trigger@disabled bc@hover:var(--outpost-line) bgc@hover:var(--outpost-white)
		.trigger > span of:hidden text-overflow:ellipsis white-space:nowrap
		.trigger > outpost-icon c:var(--outpost-muted) fs:13px tween:transform 150ms ease
		&.open .trigger bc:var(--outpost-brand) bxs:0 0 0 2px var(--outpost-auth-start)
		&.open .trigger > outpost-icon transform:rotate(180deg)
		.menu pos:absolute t:calc(100% + 6px) inset-inline-start:0 zi:80 w:100% miw:250px p:6px bd:1px solid var(--outpost-line) rd:11px bgc:var(--outpost-white) bxs:0 16px 36px black/15 ease:180ms cubic-bezier(.22,1,.36,1) o@off:0 y@off:-6px scale@off:.98 transform-origin:top var(--inline-start-side) box-sizing:border-box
		&.above .menu t:auto b:calc(100% + 6px) y@off:6px transform-origin:bottom var(--inline-start-side)
		.search h:38px d:grid gtc:18px minmax(0,1fr) ai:center g:7px px:9px mb:5px bd:1px solid var(--outpost-line) rd:8px bgc:var(--outpost-white) c:var(--outpost-muted)
		.search outpost-icon fs:15px
		.search input w:100% miw:0 p:0 bd:0 ol:none bgc:transparent c:var(--outpost-text) fs:12px
		.options mah:244px ofy:auto d:grid g:2px
		.option w:100% mih:38px d:grid gtc:minmax(0,1fr) 16px ai:center g:8px p:7px 9px bd:0 rd:7px bgc:var(--outpost-white) c:var(--outpost-text) ta:start fs:12px cursor:pointer
		.option bgc@hover:var(--outpost-soft)
		.option.active bgc:var(--outpost-auth-start) c:var(--outpost-brand)
		.option span of:hidden text-overflow:ellipsis white-space:nowrap
		.option outpost-icon fs:14px
		.empty p:12px 8px c:var(--outpost-muted) fs:11px ta:center

tag outpost-line-chart
	points = []
	secondary = []
	mini = false
	tone = 'default'
	edge = true
	ceiling = null
	observer = null

	def mount
		observer = new ResizeObserver(do draw!)
		observer.observe(self)
		window.requestAnimationFrame(do draw!)

	def rendered
		draw!

	def unmount
		observer && observer.disconnect!

	def draw
		const canvas = self.querySelector('canvas')
		return unless canvas
		const width = canvas.clientWidth
		const height = canvas.clientHeight
		return unless width and height
		const ratio = window.devicePixelRatio or 1
		canvas.width = width * ratio
		canvas.height = height * ratio
		const context = canvas.getContext('2d')
		context.scale(ratio, ratio)
		context.clearRect(0, 0, width, height)
		return unless points.length or secondary.length
		unless mini
			context.strokeStyle = window.getComputedStyle(self).getPropertyValue('--outpost-line')
			context.lineWidth = 1
			for index in [0 ... 5]
				continue if !edge and index == 0
				const position = 1 + index * (height - 2) / 4
				context.beginPath!
				context.moveTo(0, position)
				context.lineTo(width, position)
				context.stroke!
		const values = points.map(Number)
		const comparison = secondary.map(Number)
		const combined = values.concat(comparison)
		const low = mini ? Math.min(...combined) : 0
		const high = mini ? Math.max(...combined) : Number(ceiling or Math.max(...combined, 1))
		const pad = mini ? 2 : 1
		const count = Math.max(values.length, comparison.length)
		const x = do(index) pad + index / Math.max(count - 1, 1) * (width - pad * 2)
		const y = do(value) height - pad - (value - low) / Math.max(high - low, 1) * (height - pad * 2)
		const styles = window.getComputedStyle(self)
		const primary = styles.getPropertyValue('--chart-primary').trim! or styles.color
		const alternate = styles.getPropertyValue('--chart-secondary').trim! or primary
		const plot = do(series, color, fill)
			return unless series.length
			context.beginPath!
			series.forEach do(value, index)
				index ? context.lineTo(x(index), y(value)) : context.moveTo(x(index), y(value))
			context.lineWidth = mini ? 1.7 : 2
			context.lineJoin = 'round'
			context.lineCap = 'round'
			context.strokeStyle = color
			context.stroke!
			if fill
				context.lineTo(width - pad, height - pad)
				context.lineTo(pad, height - pad)
				context.closePath!
				context.globalAlpha = .08
				context.fillStyle = color
				context.fill!
				context.globalAlpha = 1
		plot(values, primary, !mini and !comparison.length)
		plot(comparison, alternate, false)

	<self .mini=mini .neutral=(tone == 'neutral') aria-hidden="true">
		<canvas>

	css self
		d:block c:var(--outpost-brand)
		--chart-primary:var(--outpost-brand)
		--chart-secondary:var(--outpost-warning)
		&.neutral --chart-primary:color-mix(in srgb,var(--outpost-muted) 72%,var(--outpost-text))
		canvas s:100% d:block
