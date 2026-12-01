package `in`.samtravels.app

import org.json.JSONObject

/** DOM controls used by the Admin acceptance journeys; waits for async select options before setting. */
internal object AdminTestUiControlSupport {
    fun resetDriverStateToIdle(database: LocalDatabase, now: String) {
        val idle = JSONObject().put("schemaVersion", 1).put("revision", 1).put("state", "idle")
        val value = JSONObject().put("value", idle)
        database.records().put(StoredRecord("driver-state", value.toString(), 1, now))
    }

    fun set(
        activity: MainActivity,
        label: String,
        value: String,
        index: Int = 0,
        await: (String, Long) -> Boolean,
        javascriptValue: (String) -> String?,
    ) {
        val name = label.replace("'", "\\'")
        val text = value.replace("'", "\\'")
        // A label's textContent includes the selected <option> text. Matching
        // that combined string can accidentally target a different field (for
        // example, a historical inactive Driver option) when labels overlap.
        // Clone the label and strip controls: this preserves nested visible label text
        // without allowing the selected option's text to contaminate field matching.
        val ready = """(() => {
            const labelText = n => {
                const clone = n.cloneNode(true);
                clone.querySelectorAll('input,select,textarea').forEach(control => control.remove());
                return (clone.textContent || '').replace(/\s+/g, ' ').trim();
            };
            const labels = [...document.querySelectorAll('label')]
                .filter(n => n.getClientRects().length > 0 && labelText(n).includes('$name'));
            return labels.some(n => {
                const c = n.querySelector('select,input,textarea');
                return c instanceof HTMLSelectElement
                    ? [...c.options].some(o => o.value === '$text' || o.textContent.trim() === '$text')
                    : Boolean(c);
            });
        })()"""
        assertTrue("Admin field/options load: " + label, await(ready, 15000))
        val js = """(() => {
            const labelText = n => {
                const clone = n.cloneNode(true);
                clone.querySelectorAll('input,select,textarea').forEach(control => control.remove());
                return (clone.textContent || '').replace(/\s+/g, ' ').trim();
            };
            let labels = [...document.querySelectorAll('label')]
                .filter(n => n.getClientRects().length > 0 && labelText(n).trim() === '$name');
            if (!labels.length) labels = [...document.querySelectorAll('label')]
                .filter(n => n.getClientRects().length > 0 && labelText(n).includes('$name'));
            labels = labels.filter(n => {
                const c = n.querySelector('select,input,textarea');
                return c instanceof HTMLSelectElement
                    ? [...c.options].some(o => o.value === '$text' || o.textContent.trim() === '$text')
                    : Boolean(c);
            });
            const n = labels[$index];
            const c = n?.querySelector('select,input,textarea');
            if (!c) return false;
            const p = c instanceof HTMLSelectElement ? HTMLSelectElement.prototype
                : c instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype
                : HTMLInputElement.prototype;
            const option = c instanceof HTMLSelectElement
                ? [...c.options].find(o => o.value === '$text' || o.textContent.trim() === '$text')
                : null;
            Object.getOwnPropertyDescriptor(p, 'value').set.call(c, option ? option.value : '$text');
            if (c instanceof HTMLSelectElement) c.dispatchEvent(new Event('input', { bubbles: true }));
            c.dispatchEvent(new Event(c instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }));
            return true;
        })()"""
        check(javascriptValue(js) == "true") { "Missing Admin field: " + label + "; page=" + javascriptValue("document.body.innerText") }
    }

    fun clickDriverWorkConfiguration(
        activity: MainActivity,
        driverName: String,
        await: (String, Long) -> Boolean,
        javascriptValue: (String) -> String?,
    ) {
        val name = driverName.replace("'", "\\'")
        val card = """(()=>{const c=[...document.querySelectorAll('#admin-section-panel-driver .admin-capability-record')].find(n=>n.textContent.includes('$name'));return !!c&&[...c.querySelectorAll('button')].some(b=>b.getClientRects().length>0&&!b.disabled&&b.textContent.trim()==='Configure for Work')})()"""
        assertTrue("Driver configuration action is visible", await(card, 10000))
        val click = """(()=>{const c=[...document.querySelectorAll('#admin-section-panel-driver .admin-capability-record')].find(n=>n.textContent.includes('$name'));const b=[...c?.querySelectorAll('button')??[]].find(x=>x.getClientRects().length>0&&!x.disabled&&x.textContent.trim()==='Configure for Work');if(!b)return false;b.click();return true})()"""
        check(javascriptValue(click) == "true") { "Missing driver Work configuration action" }
    }

    private fun assertTrue(message: String, condition: Boolean) {
        if (!condition) throw AssertionError(message)
    }

    /** Retires any active operating profiles; tests must not depend on a particular demo seed identity. */
    fun retireProfileVehicle(
        setField: (String, String) -> Unit,
        clickAction: (String) -> Unit,
        evaluate: (String) -> Unit,
        awaitCondition: (String, Long) -> Boolean,
    ) {
        val activeVehicle = """Array.from(document.querySelectorAll('#admin-section-panel-vehicle .admin-capability-record')).some(card => card.querySelector('.admin-capability-record-actions span')?.textContent.trim() === 'active')"""
        while (awaitCondition(activeVehicle, 1000)) {
            evaluate("""(()=>{const card=[...document.querySelectorAll('#admin-section-panel-vehicle .admin-capability-record')].find(n=>n.querySelector('.admin-capability-record-actions span')?.textContent.trim()==='active');const edit=[...card?.querySelectorAll('button')??[]].find(b=>b.textContent.trim()==='Edit');edit?.click();return Boolean(edit)})()""")
            setField("Lifecycle status", "inactive")
            clickAction("Save vehicle")
            check(awaitCondition("!(" + activeVehicle + ")", 15000)) {
                "Active Vehicle retirement did not complete"
            }
        }
        evaluate("document.getElementById('admin-section-trigger-driver')?.click()")
        val activeDriver = """Array.from(document.querySelectorAll('#admin-section-panel-driver .admin-capability-record')).some(card => [...card.querySelectorAll('small')].some(node => / · active(?: ·|$)/.test(node.textContent)))"""
        while (awaitCondition(activeDriver, 1000)) {
            evaluate("""(()=>{const card=[...document.querySelectorAll('#admin-section-panel-driver .admin-capability-record')].find(n=>[...n.querySelectorAll('small')].some(x=>/ · active(?: ·|$)/.test(x.textContent)));const edit=[...card?.querySelectorAll('button')??[]].find(b=>b.textContent.trim()==='Edit');edit?.click();return Boolean(edit)})()""")
            setField("Status", "inactive")
            clickAction("Save driver")
            check(awaitCondition("!(" + activeDriver + ")", 15000)) {
                "Active Driver retirement did not complete"
            }
        }
        evaluate("document.getElementById('admin-section-trigger-vehicle')?.click()")
    }
    fun vehicleSaveFailure(db: LocalDatabase, registration: String, activity: MainActivity, support: AdminFormsCapacitorAcceptanceTest) = "Vehicle saved; room=" + db.records().get("feature:vehicle:" + registration)?.json + "; ui=" + support.javascriptValue(activity, "document.body.innerText") + "; " + formStage(activity, support, "Registration number")
    
    fun formStage(activity: MainActivity, support: AdminFormsCapacitorAcceptanceTest, field: String): String {
        val prefix = if (field == "Driver name") "driver" else "vehicle"
        val stage = support.javascriptValue(activity, "Array.from(document.querySelectorAll('form.admin-capability-form')).find(f=>Array.from(f.querySelectorAll('label')).some(l=>l.textContent.includes('"+field+"')))?.dataset.saveStage || 'missing'")
        val writes = support.javascriptValue(activity, "JSON.stringify({queued:document.documentElement.dataset."+prefix+"DraftQueued,active:document.documentElement.dataset."+prefix+"DraftActive,completed:document.documentElement.dataset."+prefix+"DraftCompleted,failed:document.documentElement.dataset."+prefix+"DraftFailed})")
        return "stage=" + stage + " writes=" + writes
    }

    fun workConfigurationFailure(db: LocalDatabase, driverRecordId: String, vehicleRecordId: String, ui: String): String {
        val driverId = JSONObject(db.records().get(driverRecordId)?.json ?: "{}")
            .optJSONObject("data")?.optString("driverId").orEmpty()
        return "Work configured; ui=" + ui + "; selected=" + db.records().get("work:selected-driver")?.json +
            "; vehicle=" + db.records().get(vehicleRecordId)?.json +
            "; assignment=" + db.records().get("feature:driver-records:assignment:" + driverId)?.json
    }
}
