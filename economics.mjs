export function recommend({profile,stats=[],task_type,loaded_model,requested_model,benefit_ms,coordination_ms,worker_ms,switch_ms,cache_possible=false}){
 const finite=x=>Number.isFinite(x)&&x>=0;
 for(const x of [benefit_ms,coordination_ms,worker_ms,switch_ms])if(x!==undefined&&!finite(x))throw Error('Invalid cost estimate');
 if(profile.model==='supervisor')return {decision:'supervisor',reason:'Protected task category',measured_savings:null};
 const evidence=stats.find(s=>s.task_type===task_type&&s.route_model===profile.model&&s.thinking===profile.thinking&&s.sample_size>=10);
 const probability=evidence?.acceptance_rate??null;
 const same=loaded_model&&requested_model&&loaded_model===requested_model;
 const switchCost=same?0:switch_ms??null;
 const revision=evidence?.revision_rate??null;
 const failurePenalty=probability===null?null:worker_ms*(1-probability);
 const estimated=finite(coordination_ms)&&finite(worker_ms)&&switchCost!==null&&revision!==null?coordination_ms+worker_ms*(1+revision)+switchCost+failurePenalty:null;
 const decision=finite(benefit_ms)&&estimated!==null?(probability<0.8?'supervisor':benefit_ms>estimated?'delegate':'supervisor'):'review';
 return {decision,reason:decision==='review'?'Insufficient cost or quality evidence':decision==='delegate'?'Estimated benefit exceeds coordination and worker costs':'Estimated cost exceeds benefit',estimated_cost_ms:estimated,estimated_benefit_ms:benefit_ms??null,first_pass_acceptance:probability,revision_rate:revision,switch_cost_ms:switchCost,cache_possible,estimate_only:true,measured_savings:null};
}
