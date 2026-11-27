import mongoose from "mongoose"; import {Quotation,Invoice,Payment,QUOTE_STATUSES,INVOICE_STATUSES} from "./billing.model.js"; import Project from "../projects/project.model.js"; import {AuditEvent} from "../collaboration/collaboration.model.js"; import {totals} from "./billing.validation.js";
const fail=(r,s,m,c)=>r.status(s).json({success:false,message:m,code:c}); const owned=(u,d)=>u.role==="ADMIN"||String(d.client)===String(u._id);
export async function createQuote(req,res){try{const p=await Project.findById(req.params.projectId).lean();if(!p)return fail(res,404,"Project not found","NOT_FOUND");const q=await Quotation.create({...totals(req.body),project:p._id,client:p.client});await AuditEvent.create({actor:req.user._id,action:"QUOTATION_CREATED",resourceType:"QUOTATION",resourceId:String(q._id),metadata:{projectId:String(p._id)}});return res.status(201).json({success:true,data:{quotation:q}})}catch(e){return fail(res,400,e.message,"BAD_REQUEST")}}
export async function listQuotes(req,res){const q=await Quotation.find(req.user.role==="ADMIN"?{}:{client:req.user._id}).lean();return res.json({success:true,data:{quotations:q}})}
export async function sendQuote(req,res){try{const q=await Quotation.findById(req.params.id);if(!q)return fail(res,404,"Quotation not found","NOT_FOUND");if(q.status!==QUOTE_STATUSES.DRAFT)return fail(res,409,"Only draft quotations can be sent","INVALID_STATE");q.status=QUOTE_STATUSES.SENT;await q.save();await AuditEvent.create({actor:req.user._id,action:"QUOTATION_SENT",resourceType:"QUOTATION",resourceId:String(q._id)});return res.json({success:true,data:{quotation:q}})}catch{return fail(res,503,"Quotation service unavailable","SERVICE_UNAVAILABLE")}}
export async function acceptQuote(req,res){return transitionQuote(req,res,QUOTE_STATUSES.ACCEPTED)}
export async function declineQuote(req,res){return transitionQuote(req,res,QUOTE_STATUSES.DECLINED)}
async function transitionQuote(req,res,status){try{const q=await Quotation.findById(req.params.id);if(!q)return fail(res,404,"Quotation not found","NOT_FOUND");if(req.user.role!=="CLIENT"||String(q.client)!==String(req.user._id))return fail(res,403,"Forbidden","FORBIDDEN");if(q.status!==QUOTE_STATUSES.SENT)return fail(res,409,"Quotation cannot be updated","INVALID_STATE");q.status=status;await q.save();await AuditEvent.create({actor:req.user._id,action:status===QUOTE_STATUSES.ACCEPTED?"QUOTATION_ACCEPTED":"QUOTATION_DECLINED",resourceType:"QUOTATION",resourceId:String(q._id)});return res.json({success:true,data:{quotation:q}})}catch{return fail(res,503,"Quotation service unavailable","SERVICE_UNAVAILABLE")}}
export async function createInvoice(req,res){try{const p=await Project.findById(req.params.projectId).lean();if(!p)return fail(res,404,"Project not found","NOT_FOUND");const i=await Invoice.create({...totals(req.body),project:p._id,client:p.client,status:INVOICE_STATUSES.ISSUED});await AuditEvent.create({actor:req.user._id,action:"INVOICE_CREATED",resourceType:"INVOICE",resourceId:String(i._id),metadata:{projectId:String(p._id)}});return res.status(201).json({success:true,data:{invoice:i}})}catch(e){return fail(res,400,e.message,"BAD_REQUEST")}}
export async function listInvoices(req,res){const i=await Invoice.find(req.user.role==="ADMIN"?{}:{client:req.user._id}).lean();return res.json({success:true,data:{invoices:i}})}
export async function recordPayment(req,res){
  let session;
  try {
    const payment=req.payment;
    if(!payment)return fail(res,400,"Validated payment data is required","BAD_REQUEST");
    session=await mongoose.startSession();
    let result;
    await session.withTransaction(async()=>{
      const invoice=await Invoice.findById(req.params.id).session(session);
      if(!invoice){result={kind:"error",status:404,message:"Invoice not found",code:"NOT_FOUND"};return;}
      if(![INVOICE_STATUSES.ISSUED,INVOICE_STATUSES.PARTIALLY_PAID].includes(invoice.status)){
        result={kind:"error",status:409,message:"Invoice cannot accept payments",code:"INVALID_STATE"};return;
      }

      const existing=await Payment.findOne({provider:payment.provider,providerReference:payment.reference}).session(session);
      if(existing){
        if(String(existing.invoice)!==String(invoice._id)||existing.amount!==payment.amount){
          result={kind:"error",status:409,message:"Idempotency reference was already used for a different payment",code:"IDEMPOTENCY_CONFLICT"};return;
        }
        result={kind:"success",status:200,invoice,payment:existing,idempotent:true};
        return;
      }

      const [savedPayment]=await Payment.create([{
        invoice:invoice._id,
        amount:payment.amount,
        provider:payment.provider,
        providerReference:payment.reference,
        recordedBy:req.user._id,
      }],{session});
      await AuditEvent.create([{
        actor:req.user._id,
        action:"PAYMENT_RECORDED",
        resourceType:"INVOICE",
        resourceId:String(invoice._id),
        metadata:{paymentId:String(savedPayment._id),amount:payment.amount,provider:payment.provider},
      }],{session});
      const updatedInvoice=await Invoice.findOneAndUpdate(
        {
          _id:invoice._id,
          status:{$in:[INVOICE_STATUSES.ISSUED,INVOICE_STATUSES.PARTIALLY_PAID]},
          $expr:{$lte:[{$add:[{$ifNull:["$amountPaid",0]},payment.amount]},"$total"]},
        },
        [
          {$set:{amountPaid:{$add:[{$ifNull:["$amountPaid",0]},payment.amount]}}},
          {$set:{status:{$cond:[{$gte:["$amountPaid","$total"]},INVOICE_STATUSES.PAID,INVOICE_STATUSES.PARTIALLY_PAID]}}},
        ],
        {new:true,updatePipeline:true,session},
      );
      if(!updatedInvoice){
        const freshInvoice=await Invoice.findById(invoice._id).session(session);
        const overpayment=freshInvoice&&[INVOICE_STATUSES.ISSUED,INVOICE_STATUSES.PARTIALLY_PAID].includes(freshInvoice.status)&&freshInvoice.amountPaid+payment.amount>freshInvoice.total;
        result={kind:"error",status:409,message:overpayment?"Payment exceeds invoice balance":"Invoice cannot accept payments",code:overpayment?"OVERPAYMENT":"INVALID_STATE"};
        // Abort so neither the payment record nor a partial invoice update can commit.
        throw Object.assign(new Error("Payment transaction rejected"),{paymentOutcome:result});
      }
      result={kind:"success",status:201,invoice:updatedInvoice,payment:savedPayment,idempotent:false};
    });
    if(result.kind==="error")return fail(res,result.status,result.message,result.code);
    return res.status(result.status).json({success:true,data:{invoice:result.invoice,payment:result.payment},...(result.idempotent?{idempotent:true}:{})});
  }catch(e){
    if(e.paymentOutcome)return fail(res,e.paymentOutcome.status,e.paymentOutcome.message,e.paymentOutcome.code);
    if(e.code===11000){
      const existing=await Payment.findOne({provider:req.payment?.provider,providerReference:req.payment?.reference});
      if(existing&&String(existing.invoice)===String(req.params.id)&&existing.amount===req.payment.amount){
        const currentInvoice=await Invoice.findById(req.params.id);
        return res.json({success:true,data:{invoice:currentInvoice,payment:existing},idempotent:true});
      }
      return fail(res,409,"Idempotency reference was already used","IDEMPOTENCY_CONFLICT");
    }
    return fail(res,400,"Payment rejected","BAD_REQUEST");
  }finally{
    if(session)await session.endSession();
  }
}
export default {createQuote,listQuotes,sendQuote,acceptQuote,declineQuote,createInvoice,listInvoices,recordPayment};
