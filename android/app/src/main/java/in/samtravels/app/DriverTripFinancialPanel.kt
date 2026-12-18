package `in`.samtravels.app

import android.content.Context
import android.content.res.ColorStateList
import android.graphics.drawable.GradientDrawable
import android.os.Handler
import android.text.Editable
import android.text.TextWatcher
import android.view.View
import android.view.WindowManager
import android.widget.*
import android.text.InputType
import org.json.JSONObject
import java.math.BigDecimal
import java.util.concurrent.Executor
import java.util.concurrent.RejectedExecutionException

/** Native presentation adapter for the shared work.trip-completed-financials v1 definition. */
internal class DriverTripFinancialPanel(
 private val context:Context, private val workflow:DriverWorkflowEngine, private val executor:Executor,
 private val main:Handler, private val onRefresh:(String)->Unit,
) {
 private val visual=DriverPresentationContract.fromAssets(context)
 private val rows=linkedMapOf<String,TripForm>()
 private var heading:TextView?=null
 private var container:LinearLayout?=null

 fun attach(root:LinearLayout) {
  heading=TextView(context).apply{text="Fare and trip financials";textSize=visual.formHeadingSp;setTextColor(visual.state("pending").text);visibility=View.GONE}
  root.addView(heading)
  container=LinearLayout(context).apply{orientation=LinearLayout.VERTICAL;setPadding(0,dp(visual.fieldGap),0,0);visibility=View.GONE}
  root.addView(container)
 }

 fun render(forms:List<JSONObject>,cancellationFeeVisible:Boolean,window:WindowManager,panel:View?,params:WindowManager.LayoutParams?) {
  val ids=forms.mapNotNull{it.optJSONObject("obligation")?.optJSONObject("data")?.optString("tripId")?.takeIf{value->value.isNotBlank()}}.toSet()
  rows.keys.filter{it !in ids}.forEach{id->container?.removeView(rows.remove(id)?.root)}
  forms.forEach { entry ->
   val obligation=entry.optJSONObject("obligation")?:return@forEach
   val data=obligation.optJSONObject("data")?:return@forEach
   val tripId=data.optString("tripId")
   if(tripId.isBlank())return@forEach
   val form=rows.getOrPut(tripId){TripForm(tripId).also{container?.addView(it.root)}}
   form.render(entry.optJSONObject("draft")?:JSONObject())
  }
  val visible=rows.isNotEmpty()
  heading?.visibility=if(visible)View.VISIBLE else View.GONE
  container?.visibility=if(visible)View.VISIBLE else View.GONE
  params?.let{it.flags=if(visible||cancellationFeeVisible)it.flags and WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE.inv() else it.flags or WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE;runCatching{panel?.let{view->window.updateViewLayout(view,it)}}}
 }

 private fun dp(value:Int)=(value*context.resources.displayMetrics.density).toInt()

 private inner class TripForm(private val tripId:String) {
  val root=LinearLayout(context).apply{orientation=LinearLayout.VERTICAL;setPadding(dp(visual.overlayCompactPadding),dp(visual.fieldGap),dp(visual.overlayCompactPadding),dp(visual.fieldGap));background=GradientDrawable().apply{setColor(visual.state("pending").surface);cornerRadius=dp(visual.cardRadius).toFloat();setStroke(dp(1),visual.state("pending").border)}}
  private val title=TextView(context).apply{text="Fare required · "+tripId;textSize=visual.formHeadingSp;setTextColor(visual.textStrong)}
  private val fare=amountInput("Fare (₹)")
  private val optionalToggle=Button(context).apply{text="Add Toll / Parking (optional)";textSize=visual.labelSp;setTextColor(visual.textStrong);backgroundTintList=ColorStateList.valueOf(visual.accentSoft);minHeight=dp(visual.fieldHeight)}
  private val optional=LinearLayout(context).apply{orientation=LinearLayout.VERTICAL;visibility=View.GONE}
  private val toll=amountInput("Toll (₹)")
  private val tollPayer=payerSpinner()
  private val parking=amountInput("Parking (₹)")
  private val parkingPayer=payerSpinner()
  private val submit=Button(context).apply{text="Submit trip financials";textSize=visual.labelSp;setTextColor(visual.surfaceRaised);backgroundTintList=ColorStateList.valueOf(visual.accent);minHeight=dp(visual.fieldHeight)}
  private var suppress=false
  /** Keep active edits authoritative while asynchronous Room invalidations rerender this panel. */
  private var hasLocalEdits=false
  // A periodic Room refresh must not collapse an optional section the driver opened.
  private var optionalVisibilityTouched=false
  private var draftRevision=0
  @Volatile private var workingCopyRevision=0
  private var submissionInFlight=false
  private val status=TextView(context).apply{
   textSize=visual.labelSp;setTextColor(visual.state("pending").text)
   contentDescription="Trip financial status"
   importantForAccessibility=View.IMPORTANT_FOR_ACCESSIBILITY_YES
   accessibilityLiveRegion=View.ACCESSIBILITY_LIVE_REGION_POLITE
  }

  init {
   root.addView(title);root.addView(fare,LinearLayout.LayoutParams(-1,dp(visual.fieldHeight)))
   // Keep validation feedback adjacent to the required Fare field so it is
   // visible even when the optional fields and submit action are below the fold.
   root.addView(status)
   root.addView(optionalToggle);root.addView(optional)
   optional.addView(toll,LinearLayout.LayoutParams(-1,dp(48)));optional.addView(tollPayer)
   optional.addView(parking,LinearLayout.LayoutParams(-1,dp(48)));optional.addView(parkingPayer)
   root.addView(submit)
   optionalToggle.setOnClickListener{optionalVisibilityTouched=true;optional.visibility=if(optional.visibility==View.VISIBLE)View.GONE else View.VISIBLE}
   listOf(fare,toll,parking).forEach{it.addTextChangedListener(object:TextWatcher{
    override fun beforeTextChanged(s:CharSequence?,start:Int,count:Int,after:Int){}
    override fun onTextChanged(s:CharSequence?,start:Int,before:Int,count:Int){}
    override fun afterTextChanged(s:Editable?){if(!suppress){hasLocalEdits=true;persistDraft()}}
   })}
   listOf(tollPayer,parkingPayer).forEach{it.onItemSelectedListener=object:AdapterView.OnItemSelectedListener{
    override fun onNothingSelected(parent:AdapterView<*>?){}
    override fun onItemSelected(parent:AdapterView<*>?,view:View?,position:Int,id:Long){if(!suppress){hasLocalEdits=true;persistDraft()}}
   }}
   submit.setOnClickListener{submit()}
  }

  fun render(copy:JSONObject) {
   val values=copy.optJSONObject("values")?:JSONObject()
   if(!hasLocalEdits){
    workingCopyRevision=copy.optInt("revision",workingCopyRevision)
    suppress=true
    setText(fare,format(values,"farePaise"));setText(toll,format(values,"tollPaise"));setText(parking,format(values,"parkingPaise"))
    selectPayer(tollPayer,values.optString("tollPayer"));selectPayer(parkingPayer,values.optString("parkingPayer"))
    if(!optionalVisibilityTouched)optional.visibility=if(values.has("tollPaise")||values.has("parkingPaise"))View.VISIBLE else View.GONE
    suppress=false
   }
   refreshSubmitState()
  }

  private fun amountInput(label:String)=EditText(context).apply{
   hint=label;inputType=InputType.TYPE_CLASS_NUMBER or InputType.TYPE_NUMBER_FLAG_DECIMAL
   textSize=visual.labelSp;setTextColor(visual.textStrong);backgroundTintList=ColorStateList.valueOf(visual.border);minHeight=dp(visual.fieldHeight)
   contentDescription=label
  }
  private fun payerSpinner()=Spinner(context).apply{
   adapter=ArrayAdapter(context,android.R.layout.simple_spinner_dropdown_item,listOf("Select payer","Driver","Customer"));backgroundTintList=ColorStateList.valueOf(visual.border)
  }
  private fun selectPayer(spinner:Spinner,value:String){spinner.setSelection(when(value){"driver"->1;"customer"->2;else->0})}
  private fun setText(input:EditText,value:String){if(!input.hasFocus()&&input.text.toString()!=value)input.setText(value)}
  private fun format(values:JSONObject,key:String):String=if(values.has(key))BigDecimal.valueOf(values.optLong(key),2).setScale(2).toPlainString()else ""
  private fun parse(value:String):Long? = workflow.parseFinancialAmountToPaise(value)
  private fun payer(spinner:Spinner):String?=when(spinner.selectedItemPosition){1->"driver";2->"customer";else->null}
  private fun values():JSONObject{
   val result=JSONObject();parse(fare.text.toString())?.let{result.put("farePaise",it)}
   parse(toll.text.toString())?.let{result.put("tollPaise",it);payer(tollPayer)?.let{p->result.put("tollPayer",p)}}
   parse(parking.text.toString())?.let{result.put("parkingPaise",it);payer(parkingPayer)?.let{p->result.put("parkingPayer",p)}}
   return result
  }
  private fun canSubmit():Boolean {
   if(parse(fare.text.toString())==null)return false
   if(toll.text.isNotEmpty()&&(parse(toll.text.toString())==null||payer(tollPayer)==null))return false
   if(parking.text.isNotEmpty()&&(parse(parking.text.toString())==null||payer(parkingPayer)==null))return false
   return workflow.canSubmitTripFinancials(tripId, values())
  }
  private fun refreshSubmitState(){
   // Render and text edits must immediately reflect validation. Spinner
   // callbacks can also arrive after setSelection/layout, so reconcile once
   // more on the view queue after AdapterView has settled.
   submit.isEnabled=canSubmit()
   submit.post{submit.isEnabled=canSubmit()}
  }
  private fun persistDraft(){
   if(submissionInFlight)return
   val revision=++draftRevision
   val malformedNonEmptyAmount=listOf(fare,toll,parking).any{input->
    input.text.isNotEmpty()&&parse(input.text.toString())==null
   }
   if(malformedNonEmptyAmount){
    status.text="Invalid amount · saved draft unchanged"
    status.setTextColor(visual.state("error").text)
    status.announceForAccessibility(status.text)
    refreshSubmitState()
    return
   }
   val current=values()
   status.text="Saving draft…";status.setTextColor(visual.state("pending").text)
   try {
    executor.execute {
     val result=runCatching{workflow.updateTripFinancialDraft(tripId,current,workingCopyRevision)}
     val failure=result.exceptionOrNull()
     if(failure==null)workingCopyRevision=result.getOrThrow()
     main.post{
      if(revision!=draftRevision||submissionInFlight)return@post
      if(failure?.message=="form_copy_revision_conflict"){hasLocalEdits=false;onRefresh("Draft changed in the app; restoring the latest saved version")}
      status.text=if(failure==null)"Draft saved" else "Draft not saved · "+(failure.message?:"retry")
      status.setTextColor(visual.state(if(failure==null)"pending" else "error").text)
     }
    }
   } catch(error:RejectedExecutionException) {
    main.post{
     if(revision!=draftRevision||submissionInFlight)return@post
     status.text="Draft not saved · "+(error.message?:"retry")
     status.setTextColor(visual.state("error").text)
     refreshSubmitState()
    }
   }
   refreshSubmitState()
  }
  private fun submit(){
   if(submissionInFlight)return
   if(!canSubmit()){onRefresh("Enter Fare and select a payer for each Toll/Parking amount");return}
   val current=values();submissionInFlight=true;setFormEnabled(false);status.text="Submitting…";submit.isEnabled=false
   try {
    executor.execute{
     try{
      workflow.submitTripFinancialForm(tripId,current,workingCopyRevision)
      main.post{status.text="Trip financials submitted";status.setTextColor(visual.state("pending").text);onRefresh("Fare and trip financials submitted")}
     }catch(error:Exception){main.post{submissionInFlight=false;hasLocalEdits=false;setFormEnabled(true);status.text="Not submitted · "+(error.message?:"retry");status.setTextColor(visual.state("error").text);refreshSubmitState();onRefresh("Trip financials not submitted · "+(error.message?:"retry"))}}
    }
   } catch(error:RejectedExecutionException) {
    main.post{
     submissionInFlight=false
     setFormEnabled(true)
     status.text="Not submitted · "+(error.message?:"retry")
     status.setTextColor(visual.state("error").text)
     refreshSubmitState()
    }
   }
  }
  private fun setFormEnabled(enabled:Boolean){
   fare.isEnabled=enabled;toll.isEnabled=enabled;parking.isEnabled=enabled
   tollPayer.isEnabled=enabled;parkingPayer.isEnabled=enabled;optionalToggle.isEnabled=enabled
  }
  private fun dp(value:Int)=(value*context.resources.displayMetrics.density).toInt()
 }
}
