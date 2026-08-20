
export const builderForRRA = (customerId) => {
return [{
        fieldName: "Document Id",
        fieldValue: customerId
    }]
}
export const builderForIremboPay = (customerId) => {
return [
    {
        fieldName: "invoiceNumber",
        fieldValue: customerId
    },
    {
        fieldName: "paymentChannel",
        fieldValue: "ECOBANK_APP_MOBILE"
    },
]
}

export const builderForElectricity = (customerId) => {
    return [{
        fieldName: "METER_NUMBER",
        fieldValue: customerId

    }

]
}
export const builderForWasac= (customerId) => {
    return [{
        fieldName: "CUSTOMER ID",
        fieldValue: customerId

    }]
}
export const builderForCanalPlus= (customerId) => {
    return [{
        fieldName: "CARD_NO",
        fieldValue: customerId

    }]
}
export const builderForStartime= (customerId) => {
    return [{
        fieldName: "CUSTOMER ID",
        fieldValue: customerId

    }]
}



export const builderForRNIT= (customerId, billerDetailsFormData, telEmail,names, nationalId,identityType,accountNumber,gender) => {
    return [
        {
        fieldName: "TelEmail",
        fieldValue: telEmail
        },
         {
        fieldName: "Names",
        fieldValue: names
        },
         {
        fieldName: "National ID",
        fieldValue: nationalId
        },
         {
        fieldName: "Identification",
        fieldValue: identityType //"National ID | Passport"
        },
         {
        fieldName: "Ecobank account numbe",
        fieldValue: accountNumber
        },
         {
        fieldName: "Gender",
        fieldValue: gender //Male/Female
        },
         
]
    
}