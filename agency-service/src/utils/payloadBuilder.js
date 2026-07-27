//Airtime
export const buildAirtimePayload = ({ amount, requestId, ccy, customerId, clientPhone, agentCategory }) => {
  let transferTypeId = "66";
  let toMemberId = '18';

  // Clean the customerId by removing any non-digit characters for validation
  const cleanedNumber = customerId.toString().replace(/\D/g, '');

  // Check if it's an MTN number
  const isMtnNumber = /^(078|079|25078|25079)/.test(cleanedNumber);

  // Check if it's an Airtel number
  const isAirtelNumber = /^(072|073|25072|25073)/.test(cleanedNumber);

  // For MTN numbers, set transferTypeId to 130 for all categories except Corporate
  if (isMtnNumber && agentCategory !== 'Corporate') {
    transferTypeId = "130";
    toMemberId = '18';
  }
  // For Corporate
  else if (agentCategory === 'Corporate') {
    transferTypeId = "67";
    toMemberId = '18';
  }
  // For TCP
  else if (agentCategory === 'TCP') {
    transferTypeId = "114";
    toMemberId = '18';
  }
  // For Client
  else if (agentCategory === 'Client') {
    transferTypeId = "116";
    toMemberId = '18';
  }
  // For Airtel or other categories, it will use the default transferTypeId "66"

  return {
    amount,
    toMemberId: toMemberId,
    transferTypeId: transferTypeId,
    currencySymbol: ccy,
    description: 'Airtime Purchase',
    customValues: [
      { internalName: "trans_id", fieldId: "85", value: requestId },
      { internalName: "net_amount", fieldId: "87", value: amount },
    //  { internalName: "clientphone", fieldId: "90", value: customerId },
    ],
  };
};
//Electricity
export const buildElecticityPayload = ({
  amount,
  requestId,
  ccy,
  customerId,
  clientPhone,
  agentCategory
}) => {
  let transferTypeId = "70";
  let toMemberId = '18';
  if (agentCategory === 'Corporate') {
    transferTypeId = "71";
    toMemberId = '18';
  } else if (agentCategory === 'TCP') {
    transferTypeId = "70";
    toMemberId = '18';
  } else if (agentCategory === 'Client') {
    transferTypeId = "116";
    toMemberId = '18';
  }
  return {

    toMemberId: toMemberId,
    amount: amount,
    transferTypeId: transferTypeId,
    currencySymbol: ccy,
    description: "Electricity Payment",
    customValues: [
      {
        internalName: "meterNumber",
        fieldId: "86",
        value: customerId
      },
      {
        internalName: "trans_id",
        fieldId: "85",
        value: requestId
      },
      {
        internalName: "net_amount",
        fieldId: "87",
        value: amount
      },
      {
        internalName: "clientphone",
        fieldId: "90",
        value: clientPhone
      }

    ]
  }
};

//Startime
export const buildStartimePayload = ({
  amount,
  requestId,
  ccy,
  customerId,
  clientPhone,
  agentCategory
}) => {
  let transferTypeId = "74";
  let toMemberId = '18';
  if (agentCategory === 'Corporate') {
    transferTypeId = "75";
    toMemberId = '18';
  } else if (agentCategory === 'TCP') {
    transferTypeId = "74";
    toMemberId = '18';
  } else if (agentCategory === 'Client') {
    transferTypeId = "116";
    toMemberId = '18';
  }
  return {
    toMemberId: toMemberId,
    amount: amount,
    transferTypeId: transferTypeId,
    currencySymbol: "Rwf",
    description: "Startimes Subscription",
    customValues: [{
      internalName: "trans_id",
      fieldId: "85",
      value: requestId
    },
    {
      internalName: "net_amount",
      fieldId: "87",
      value: amount
    },
    {
      internalName: "clientphone",
      fieldId: "90",
      value: clientPhone
    }

    ]

  }
};

//Startime
export const buildBulkSMSPindoPayload = ({
  amount,
  requestId,
  ccy,
  customerId,
  clientPhone,
  agentCategory
}) => {
  let transferTypeId = "31";
  let toMemberId = '3';
  if (agentCategory === 'Corporate') {
    transferTypeId = "38";
    toMemberId = '3';
  } else if (agentCategory === 'TCP') {
    transferTypeId = "31";
    toMemberId = '3';
  } else if (agentCategory === 'Client') {
    transferTypeId = "116";
    toMemberId = '3';
  }
  return {

    toMemberId: toMemberId,
    amount: amount,
    transferTypeId: transferTypeId,
    currencySymbol: "Rwf",
    description: "Bulk SMS"
  }
};


//RRA
export const buildRRABillerPayload = ({
  amount,
  requestId,
  ccy,
  customerId,
  clientPhone,
  billerCode,
  netAmount,
  agentCategory
}) => {
  let transferTypeId = "82";
  let toMemberId = '18';
  if (agentCategory === 'Corporate') {
    transferTypeId = "83";
    toMemberId = '18';
  } else if (agentCategory === 'TCP') {
    transferTypeId = "82";
    toMemberId = '18';
  } else if (agentCategory === 'Client') {
    transferTypeId = "116";
    toMemberId = '18';
  }

  return {

    toMemberId: toMemberId,
    amount: amount,
    transferTypeId: transferTypeId,
    currencySymbol: ccy,
    description: "RRA Payment",
    customValues: [
      {
        internalName: "tax_identification_number",
        fieldId: "82",
        value: customerId
      },
      {
        internalName: "tax_document_id",
        fieldId: "84",
        value: customerId
      },
      {
        internalName: "taxpayer",
        fieldId: "89",
        value: clientPhone
      },
      {
        internalName: "trans_id",
        fieldId: "118",
        value: requestId
      },
      {
        internalName: "net_amount",
        fieldId: "119",
        value: netAmount
      }
    ]
  }
};

//Ecobank Cash In
export const buildEcoCashInPayload = ({
  amount,
  sendername,
  senderphone,
  senderaccount,
  narration,
  ccy,
  description
}) => ({
  toMemberId: "884",
  amount: amount,
  transferTypeId: "106",
  currencySymbol: ccy,
  description: description
});

//Ecobank Cash Out

export const buildEcoCashOutPayload = ({
  amount,
  sendername,
  senderphone,
  senderaccount,
  ccy,
  subagentcode
}) => ({
  toMemberId: subagentcode,
  amount: amount,
  transferTypeId: "105",
  currencySymbol: ccy,
  description: "Agency Banking Client Account Withdrawal"
});

//Generic
export const buildGenericBillerPayload = ({
  amount,
  requestId,
  ccy,
  customerId,
  clientPhone,
  billerCode,
}) => ({
  amount,
  toMemberId: '56', // Can vary by biller
  transferTypeId: '78', // Can vary by biller
  currencySymbol: ccy,
  description: `${billerCode.toUpperCase()} Payment`,
  customValues: [
    {
      internalName: 'trans_id',
      fieldId: '118',
      value: requestId,
    },
    {
      internalName: 'bill_account',
      fieldId: '120',
      value: customerId,
    },
    {
      internalName: 'phone_number',
      fieldId: '121',
      value: clientPhone,
    },
  ],
});
//Bulk sms 

export const buildBulkSmsBillerPayload = ({
  amount,
  requestId,
  ccy,
  customerId,
  clientPhone,
  billerCode,
  description
}) => ({
  toMemberId: "35",
  amount: amount,
  transferTypeId: "51",
  currencySymbol: ccy,
  description: description

});




//Agency Banking Ecobank
// export const agencyBankingDepositPayLoad = ({
//   amount,
//   requestId,
//   ccy,
//   customerId,
//   clientPhone,
//   billerCode,
//   description
// }) => (
//   {
//     toMemberId: "884",
//     amount: amount,
//     transferTypeId: "106",
//     currencySymbol: ccy,
//     description: description
//   }
// )
// export const agencyBankingWithdrawPayLoad = ({
//   amount,
//   requestId,
//   ccy,
//   customerId,
//   clientPhone,
//   billerCode,
//   description
// }) => (
//   {
//     toMemberId: "142",
//     amount: amount,
//     transferTypeId: "121",
//     currencySymbol: ccy,
//     description: description
//   }
// )

//RRA Ecobank
export const buildRRAEcobankBillerPayload = ({
  amount,
  requestId,
  ccy,
  customerId,
  clientPhone,
  netAmount
}) => ({
  toMemberId: "884",
  amount: amount,
  transferTypeId: "111",
  currencySymbol: "Rwf",
  description: "RRA Tax Payment",
  customValues: [
    {
      internalName: "tax_identification_number",
      fieldId: "46",
      value: customerId
    },
    {
      internalName: "validation_id",
      fieldId: "47",
      value: customerId
    },
    {
      internalName: "tax_document_id",
      fieldId: "48",
      value: customerId
    },
    {
      internalName: "tax_center",
      fieldId: "49",
      value: ""
    },
    {
      internalName: "declaration_date",
      fieldId: "50",
      value: "2024-02-09"
    },
    {
      internalName: "full_payment_status",
      fieldId: "51",
      value: "Successful"
    },
    {
      internalName: "tax_type",
      fieldId: "52",
      value: ""
    },
    {
      internalName: "taxpayer",
      fieldId: "53",
      value: ""
    },
    {
      internalName: "createdat",
      fieldId: "54",
      value: "2024-02-09"
    },
    {
      internalName: "updatedat",
      fieldId: "55",
      value: "2024-02-09"
    },
    {
      internalName: "receiptNo",
      fieldId: "56",
      value: requestId
    },
    {
      internalName: "clientphone",
      fieldId: "90",
      value: "0785644568"
    },{
    internalName : "trans_id",
    fieldId: "85",
    value : requestId
        },
             {
    internalName : "net_amount",
    fieldId: "87",
    value: netAmount
             }
  ]
});

//Electricity
export const buildEcobankElecticityPayload = ({
  amount,
  requestId,
  ccy,
  customerId,
  clientPhone
}) => ({
  toMemberId: "884",
  amount: amount,
  transferTypeId: "108",
  currencySymbol: "Rwf",
  description: "Agency Banking Electricity Payment",
  customValues: [
    {
      internalName: "meterNumber",
      fieldId: "86",
      value: customerId
    },
    {
      internalName: "trans_id",
      fieldId: "85",
      value: requestId
    },
    {
      internalName: "net_amount",
      fieldId: "87",
      value: amount
    }
  ]
});

//Wasac
export const buildEcobankWasacPayload = ({
  amount,
  requestId,
  ccy,
  customerId,
  clientPhone
}) => ({
  toMemberId: "884",
  amount: amount,
  transferTypeId: "113",
  currencySymbol: "Rwf",
  description: "Agency Banking Water Payment",
  customValues: [
    
    {
      internalName: "meterNumber",
      fieldId: "86",
      value: customerId
    },

    {
      internalName: "trans_id",
      fieldId: "85",
      value: requestId
    },
    {
      internalName: "net_amount",
      fieldId: "87",
      value: amount
    }
  ]
});

//Startime
export const buildEcobankStartimePayload = ({
  amount,
  requestId,
  ccy,
  customerId,
  clientPhone
}) => ({
  toMemberId: "884",
  amount: amount,
  transferTypeId: "112",
  currencySymbol: "Rwf",
  description: "Agency Banking Startimes Subcription",
  customValues: [
    {
    internalName: "subscription_id",
    fieldId : "97",
    value: customerId
    },
    {
      internalName: "trans_id",
      fieldId: "85",
      value: requestId
    },
    {
      internalName: "net_amount",
      fieldId: "87",
      value: amount
    }
  ]
});

//Startime
export const buildEcobankCanalPlusPayload = ({
  amount,
  requestId,
  ccy,
  customerId,
  clientPhone
}) => ({
  toMemberId: "884",
  amount: amount,
  transferTypeId: "112",
  currencySymbol: "Rwf",
  description: "Agency Banking Canal Plus Subscription",
  customValues: [
     {
    internalName: "subscription_id",
    fieldId : "97",
    value: customerId
    },
    {
      internalName: "trans_id",
      fieldId: "85",
      value: requestId
    },
    {
      internalName: "net_amount",
      fieldId: "87",
      value: amount
    }
  ]
});


//ECOBANK IREMBO PAY
export const buildEcobankIremboPayPayload = ({
  amount,
  requestId,
  ccy,
  customerId,
  clientPhone
}) => ({
  toMemberId: "884",
  amount: amount,
  transferTypeId: "109",
  currencySymbol: "Rwf",
  description: "Agency Banking IREMBO Payment",
  customValues: [
    {
      internalName: "bill_id",
      fieldId: "96",
      value: customerId
    },

    {
      internalName: "trans_id",
      fieldId: "85",
      value: requestId
    },
    {
      internalName: "net_amount",
      fieldId: "87",
      value: amount
    }
  ]
});

//ECOBANK RNIT PAY
export const buildEcobankRNITPayPayload = ({
  amount,
  requestId,
  ccy,
  customerId,
  clientPhone
}) => ({
  toMemberId: "884",
  amount: amount,
  transferTypeId: "110",
  currencySymbol: "Rwf",
  description: "Agency Banking RNIT Payment",
  customValues: [
    {
      internalName: "client_firstname",
      fieldId: "69",
      value: ""
    },
    {
      internalName: "client_lastname",
      fieldId: "70",
      value: ""
    },
    {
      internalName: "phone_number",
      fieldId: "72",
      value: clientPhone
    },
    {
      internalName: "national_id_number",
      fieldId: "73",
      value: customerId
    },
    {
      internalName: "trans_id",
      fieldId: "85",
      value: requestId
    },
    {
      internalName: "net_amount",
      fieldId: "79",
      value: amount
    }
  ]
});



