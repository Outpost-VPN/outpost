import {language, setLanguage, t} from './locales/i18n.imba'
import {setTimezone} from './context.imba'

export def adminBase
	const first = window.location.pathname.match(/^(\/[^/]+)/)
	first ? first[1] : '/admin'

def pathnow
	const base = adminBase!
	const value = window.location.pathname.startsWith(base) ? window.location.pathname.slice(base.length).replace(/^\/+/, '') : ''
	return value ? "/{value}" : '/'

def canonical path
	const value = path.length > 1 ? path.replace(/\/+$/, '') : path
	const routes = ['/', '/connections', '/protocols', '/engines', '/routes', '/journal', '/access', '/settings', '/login', '/onboarding', '/invite']
	routes.includes(value) ? value : '/'

def pagetitle path
	return "Outpost · {t('title.onboarding')}" if path.startsWith('/onboarding')
	return "Outpost · {t('title.login')}" if path.startsWith('/login')
	return "Outpost · {t('invite.title')}" if path.startsWith('/invite')
	return "Outpost · {t('title.access')}" if path == '/access'
	return "Outpost · {t('title.settings')}" if path == '/settings'
	return "Outpost · {t('connections.title')}" if path == '/connections'
	return "Outpost · {t('routes.title')}" if path == '/routes'
	return "Outpost · {t('nav.engines')}" if path == '/engines'
	return "Outpost · {t('nav.protocols')}" if path == '/protocols'
	return "Outpost · {t('system.log')}" if path == '/journal'
	"Outpost · {t('title.overview')}"

export class Store
	data = null
	loading = true
	refreshing = false
	error = null
	stale = null
	path = canonical(pathnow!)
	dialog = null
	dialogKey = 0
	trigger = null
	selected = null
	confirmation = null
	hold = false
	trafficPeriod = '30d'
	security = null
	pending = false
	cycle = null
	source = null
	timer = null
	watcher = null
	connected = false
	started = false
	epoch = 0
	trafficSeq = 0
	journalRevision = 0

	def constructor
		const rawPath = pathnow!
		if path != rawPath
			window.history.replaceState({}, '', "{adminBase!}{path}")
		try
			trafficPeriod = window.localStorage.getItem('outpost:traffic-period') or '30d'
		catch
			trafficPeriod = '30d'
		title!
		window.addEventListener 'popstate', do
			const raw = pathnow!
			path = canonical(raw)
			window.history.replaceState({}, '', "{adminBase!}{path}") if path != raw
			title!
			dialog = null
			self.flush!
			self.changed!
		window.document.addEventListener 'visibilitychange', do self.visibility!
		window.addEventListener 'online', do self.resume!
		window.addEventListener 'offline', do self.stop!
		window.addEventListener 'keydown', do(event)
			return if event.defaultPrevented or !dialog
			if event.key == 'Escape'
				return if window.document.querySelector('outpost-settings-select.open, .diff-backdrop, .picker-popover')
				event.preventDefault!
				self.close!
			elif event.key == 'Tab'
				self.trap(event)

	get live?
		!path.startsWith('/login') and !path.startsWith('/onboarding') and !path.startsWith('/invite')

	def flush
		imba.commit!
		imba.scheduler.tick! unless imba.scheduler.syncing$

	def start
		started = true
		load! if live?

	def destroy
		started = false
		stop!

	def load
		pending = true
		return cycle if cycle
		cycle = drain!
		try
			await cycle
		finally
			cycle = null
			load! if pending

	def drain
		refreshing = true
		while pending
			pending = false
			await pull!
		refreshing = false
		flush!

	def pull
		const initial = !data
		const runEpoch = epoch
		const periodValue = trafficPeriod
		loading = initial
		error = null if initial
		try
			const response = await window.fetch("/api/v1/dashboard?period={periodValue}", {headers: {'X-Outpost-Language': language!}})
			return if runEpoch != epoch
			if response.status == 401
				self.expire!
				return
			unless response.ok
				const failure = await responseJson(response)
				throw new Error(self.problem(failure))
			const snapshot = await responseJson(response)
			return if runEpoch != epoch
			if periodValue != trafficPeriod
				if data and data.traffic and data.traffic.period == trafficPeriod
					snapshot.traffic = data.traffic
				else
					pending = true
			data = snapshot
			journalRevision = snapshot.revision or 0
			setTimezone(snapshot.auth.owner.timezone) if snapshot.auth.owner and snapshot.auth.owner.timezone
			await setLanguage(snapshot.auth.owner.language) if snapshot.auth.owner and snapshot.auth.owner.language
			return if runEpoch != epoch
			title!
			security = snapshot.security
			stale = null
			error = null
			self.goto('/', false) if path.startsWith('/login')
			self.connect! if live?
		catch issue
			return if runEpoch != epoch
			if data
				stale = issue.message
			else
				error = issue.message
		finally
			loading = false
			watch! if data
			flush!

	def watch
		const operation = (data.operations or []).find do(item) item.kind == 'update.apply'
		const active = data.system.updates.status == 'preparing' or (operation and ['queued', 'running'].includes(operation.status))
		if active
			return if watcher
			const tick = do
				watcher = null
				self.load!
			watcher = window.setTimeout(tick, 1000)
		elif watcher
			window.clearTimeout(watcher)
			watcher = null

	def api method, url, body = undefined, extra = {}
		const options = {method: method, headers: {'content-type': 'application/json', 'X-Outpost-Language': language!}}
		options.body = JSON.stringify(body) if body != undefined
		const response = await window.fetch(url, options)
		if response.status == 401
			let failure = null
			try failure = await response.json!
			self.expire! unless extra.redirectOn401 == false
			throw new Error(problem(failure))
		const payload = response.status == 204 ? null : await responseJson(response)
		if !response.ok
			throw new Error(problem(payload))
		return payload

	def responseJson response
		try
			return await response.json!
		catch
			throw new Error(t('error.http', {status: response.status}))

	def problem payload
		return payload.message if payload and payload.message
		return payload.error.message if payload and payload.error and payload.error.message
		t('error.request')

	def mutate method, url, body = undefined
		try
			const result = await api(method, url, body)
			await load!
			return result
		catch issue
			error = issue.message
			flush!
			throw issue

	def secure
		try
			security = await api('GET', '/api/v1/security')
			data.security = security if data
		catch issue
			error = issue.message
		finally
			flush!

	def period value
		return if value == trafficPeriod
		const previous = trafficPeriod
		trafficPeriod = value
		const seq = ++trafficSeq
		const runEpoch = epoch
		try
			const traffic = await api('GET', "/api/v1/traffic?period={value}")
			if seq == trafficSeq and runEpoch == epoch and data
				data.traffic = traffic
				try
					window.localStorage.setItem('outpost:traffic-period', value)
				catch issue
					console.warn '[STORAGE] Traffic period is not persisted:', issue
		catch issue
			if seq == trafficSeq and runEpoch == epoch
				trafficPeriod = (data and data.traffic and data.traffic.period) or previous
				error = issue.message
				throw issue
		finally
			flush!

	def pullTraffic targetRevision
		return unless data
		const seq = trafficSeq
		const runEpoch = epoch
		try
			const [traffic, connectionsPayload] = await Promise.all([
				api('GET', "/api/v1/traffic?period={trafficPeriod}")
				api('GET', '/api/v1/connections')
			])
			return unless data and seq == trafficSeq and runEpoch == epoch
			if data.revision < targetRevision
				data.traffic = traffic
				data.connections = connectionsPayload.connections if connectionsPayload and connectionsPayload.connections
				data.revision = targetRevision
				stale = null
				flush!
		catch
			load! if runEpoch == epoch and live?

	def signal event
		try
			const update = JSON.parse(event.data or '{}')
			return if update.revision == undefined
			const current = (data and data.revision) or 0
			if update.revision < current
				load!
				return
			return unless update.revision > current
			if update.reason == 'traffic' and update.revision == current + 1 and !pending and !cycle
				pullTraffic(update.revision)
			else
				load!
		catch
			return

	def connect
		return unless started and data and live? and !window.document.hidden
		return if source
		source = new window.EventSource('/api/v1/dashboard/events')
		source.addEventListener 'open', do
			connected = true
			self.poll(false)
			imba.commit!
		source.addEventListener 'ready', do(event) self.signal(event)
		source.addEventListener 'snapshot', do(event) self.signal(event)
		source.addEventListener 'heartbeat', do
			connected = true
			self.poll(false)
		source.addEventListener 'error', do
			connected = false
			if source and source.readyState == window.EventSource.CLOSED
				source.close!
				source = null
			self.poll(true) unless window.document.hidden
			imba.commit!

	def poll enabled
		if enabled
			return if timer
			const tick = do self.load!
			timer = window.setInterval(tick, 30000)
		elif timer
			window.clearInterval(timer)
			timer = null

	def stop
		if source
			source.close!
			source = null
		if timer
			window.clearInterval(timer)
			timer = null
		if watcher
			window.clearTimeout(watcher)
			watcher = null
		connected = false

	def visibility
		if window.document.hidden
			stop!
		else
			resume!

	def resume
		return unless started and live? and !window.document.hidden
		load!
		connect!

	def changed
		if live?
			load!
			connect!
		else
			stop!

	def expire
		epoch++
		stop!
		pending = false
		hold = false
		data = null
		security = null
		setTimezone(null)
		loading = false
		goto('/login', false) unless path.startsWith('/login')

	def open name
		trigger ||= window.document.activeElement
		dialogKey++
		dialog = name
		hold = false
		error = null
		flush!
		window.requestAnimationFrame do self.focus!

	def close
		return if hold
		const target = trigger
		dialog = null
		selected = null
		confirmation = null
		trigger = null
		flush!
		window.requestAnimationFrame do target.focus! if target and target.isConnected

	def focus
		const views = Array.from(window.document.querySelectorAll('[role="dialog"]'))
		return unless views.length
		const view = views[views.length - 1]
		const target = view.querySelector('[autofocus], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])') or view
		target.focus!

	def trap event
		const views = Array.from(window.document.querySelectorAll('[role="dialog"]'))
		return unless views.length
		const view = views[views.length - 1]
		const items = Array.from(view.querySelectorAll('button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])')).filter do(item) !item.hidden and item.getAttribute('aria-hidden') != 'true'
		return unless items.length
		const first = items[0]
		const last = items[items.length - 1]
		if event.shiftKey and window.document.activeElement == first
			event.preventDefault!
			last.focus!
		elif !event.shiftKey and window.document.activeElement == last
			event.preventDefault!
			first.focus!

	def enterDashboard
		# Navigation renders synchronously. Start one load and wait for its result.
		self.goto('/', false)
		await self.load!

	def goto next, refresh = true
		const base = adminBase!
		const target = next.startsWith('/') ? next : "/{next}"
		window.history.pushState({}, '', "{base}{target}")
		path = canonical(target.split(/[?#]/)[0])
		title!
		dialog = null
		flush!
		changed! if refresh

	def title
		window.document.title = pagetitle(path)
