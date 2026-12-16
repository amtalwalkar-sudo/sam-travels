package `in`.samtravels.app

import android.content.Context
import android.content.res.ColorStateList
import android.graphics.drawable.GradientDrawable
import android.os.Handler
import android.text.Editable
import android.text.TextWatcher
import android.view.View
import android.view.WindowManager
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.TextView
import android.text.InputType
import java.math.BigDecimal
import java.util.concurrent.Executor
import java.util.concurrent.RejectedExecutionException

/** Focused native presentation adapter for the shared cancellation-fee v1 form. */
internal class DriverCancellationFeePanel(
    private val context:Context,
    private val workflow:DriverWorkflowEngine,
    private val executor:Executor,
    private val main:Handler,
    private val onRefresh:(String)->Unit,
) {
    private val visual=DriverPresentationContract.fromAssets(context)
    private var tripId:String?=null
    private var label:TextView?=null
    private var input:EditText?=null
    private var saveButton:Button?=null
    private var status:TextView?=null
    private var draftGeneration=0
    @Volatile private var workingCopyRevision=0
    private var submissionInFlight=false
    private var hasLocalEdits=false
    private var suppressChanges=false

    fun attach(root:LinearLayout) {
        label=TextView(context).apply {
            text="Cancellation fee required";textSize=visual.formHeadingSp
            setTextColor(visual.state("pending").text);visibility=View.GONE
        }
        root.addView(label)
        input=EditText(context).apply {
            hint="Cancellation fee (₹)"
            inputType=InputType.TYPE_CLASS_NUMBER or InputType.TYPE_NUMBER_FLAG_DECIMAL
            textSize=visual.labelSp
            setTextColor(visual.textStrong)
            backgroundTintList=ColorStateList.valueOf(visual.border)
            minHeight=dp(visual.fieldHeight)
            contentDescription="Required cancellation fee in rupees"
            visibility=View.GONE
            addTextChangedListener(object:TextWatcher {
                override fun beforeTextChanged(s:CharSequence?,start:Int,count:Int,after:Int){}
                override fun onTextChanged(s:CharSequence?,start:Int,before:Int,count:Int){}
                override fun afterTextChanged(s:Editable?) {
                    if(suppressChanges)return
                    hasLocalEdits=true
                    val currentTrip=tripId?:return
                    val raw=s?.toString().orEmpty()
                    val paise=parsePaise(raw)
                    saveButton?.isEnabled=paise!=null
                    if(raw.isNotEmpty()&&paise==null){
                        draftGeneration++
                        status?.text="Invalid fee · saved draft unchanged"
                        status?.setTextColor(visual.state("error").text)
                        return
                    }
                    persistDraft(currentTrip,paise)
                }
            })
        }
        root.addView(input,LinearLayout.LayoutParams(dp(visual.overlayWidth-visual.overlayCompactPadding*2),dp(visual.fieldHeight)))
        saveButton=Button(context).apply {
            text="Save cancellation fee";textSize=visual.labelSp;setTextColor(visual.surfaceRaised);backgroundTintList=ColorStateList.valueOf(visual.accent);minHeight=dp(visual.fieldHeight);visibility=View.GONE
            setOnClickListener { submit() }
        }
        root.addView(saveButton)
        status=TextView(context).apply { textSize=visual.labelSp;setTextColor(visual.state("pending").text);visibility=View.GONE }
        root.addView(status)
    }

    fun render(
        currentTripId:String?,feePaise:Long?,copyRevision:Int,visible:Boolean,canSubmit:Boolean,
        window:WindowManager,panel:View?,params:WindowManager.LayoutParams?,
    ) {
        if(tripId!=currentTripId)hasLocalEdits=false
        if(!hasLocalEdits)workingCopyRevision=copyRevision
        label?.text="Cancellation fee required"
        label?.setTextColor(visual.state("pending").text)
        tripId=currentTripId
        label?.visibility=if(visible)View.VISIBLE else View.GONE
        status?.visibility=if(visible)View.VISIBLE else View.GONE
        input?.visibility=if(visible)View.VISIBLE else View.GONE
        saveButton?.visibility=if(visible)View.VISIBLE else View.GONE
        val text=feePaise?.let{BigDecimal.valueOf(it,2).setScale(2).toPlainString()}.orEmpty()
        if(!hasLocalEdits&&input?.text?.toString()!=text) {
            suppressChanges=true
            input?.setText(text)
            input?.setSelection(input?.text?.length?:0)
            suppressChanges=false
        }
        saveButton?.isEnabled=if(hasLocalEdits)parsePaise(input?.text?.toString().orEmpty())!=null else canSubmit
        params?.let {
            it.flags=if(visible)it.flags and WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE.inv()
                else it.flags or WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE
            runCatching { panel?.let { view -> window.updateViewLayout(view,it) } }
        }
    }

    private fun parsePaise(value:String):Long? = workflow.parseCancellationFeeToPaise(value)

    private fun persistDraft(currentTrip:String,fee:Long?) {
        val revision=++draftGeneration
        status?.text="Saving draft…"
        status?.setTextColor(visual.state("pending").text)
        try {
            executor.execute {
                val result=runCatching { workflow.updateCancellationFeeDraft(currentTrip,fee,workingCopyRevision) }
                val failure=result.exceptionOrNull()
                if(failure==null)workingCopyRevision=result.getOrThrow()
                main.post {
                    if(revision!=draftGeneration || submissionInFlight || tripId!=currentTrip)return@post
                    if(failure?.message=="form_copy_revision_conflict"){hasLocalEdits=false;onRefresh("Draft changed in the app; restoring the latest saved version")}
                    status?.text=if(failure==null) "Draft saved" else "Draft not saved · "+(failure.message?:"retry")
                    status?.setTextColor(visual.state(if(failure==null)"pending" else "error").text)
                }
            }
        } catch(error:RejectedExecutionException) {
            main.post {
                if(revision!=draftGeneration || submissionInFlight || tripId!=currentTrip)return@post
                status?.text="Draft not saved · "+(error.message?:"retry")
                status?.setTextColor(visual.state("error").text)
            }
        }
    }

    private fun submit() {
        if(submissionInFlight)return
        val currentTrip=tripId?:return
        val fee=parsePaise(input?.text?.toString().orEmpty())
        if(fee==null) { label?.text="Enter a valid fee; ₹0 is allowed";label?.setTextColor(visual.state("error").text);return }
        submissionInFlight=true
        input?.isEnabled=false
        saveButton?.isEnabled=false
        status?.text="Submitting…"
        try {
            executor.execute {
                try {
                    workflow.submitCancellationFeeForm(currentTrip,fee,workingCopyRevision)
                    main.post { hasLocalEdits=false;status?.text="Cancellation fee submitted";submissionInFlight=false;onRefresh("Cancellation fee saved") }
                } catch(error:Exception) {
                    main.post { submissionInFlight=false;hasLocalEdits=false;input?.isEnabled=true;saveButton?.isEnabled=parsePaise(input?.text?.toString().orEmpty())!=null;status?.text="Not submitted · "+(error.message?:"retry");status?.setTextColor(visual.state("error").text);onRefresh("Cancellation fee not saved · "+(error.message?:"retry")) }
                }
            }
        } catch(error:RejectedExecutionException) {
            main.post {
                submissionInFlight=false
                input?.isEnabled=true
                saveButton?.isEnabled=parsePaise(input?.text?.toString().orEmpty())!=null
                status?.text="Not submitted · "+(error.message?:"retry")
                status?.setTextColor(visual.state("error").text)
            }
        }
    }

    private fun dp(value:Int)=(value*context.resources.displayMetrics.density).toInt()
}
