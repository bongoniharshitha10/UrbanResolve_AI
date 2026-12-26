const mongoose = require('mongoose');

const complaintSchema = new mongoose.Schema(
  {
    citizen: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    description: {
      type: String,
      required: true,
      trim: true,
    },
    category: {
      type: String,
      trim: true,
    },
    status: {
      type: String,
      required: true,
      enum: ['Reported', 'Verified', 'Assigned', 'In Progress', 'Resolved', 'Withdrawn'],
      default: 'Reported',
    },
    severity: {
      type: String,
      enum: ['Low', 'Medium', 'High', 'Critical'],
    },
    imageUrl: {
      type: String,
      trim: true,
    },
    imageMetadata: {
      publicId: {
        type: String,
        trim: true,
      },
      format: {
        type: String,
        trim: true,
      },
      width: {
        type: Number,
      },
      height: {
        type: Number,
      },
      bytes: {
        type: Number,
      },
      originalFilename: {
        type: String,
        trim: true,
      },
      uploadedAt: {
        type: Date,
      },
    },
    location: {
      type: {
        type: String,
        enum: ['Point'],
        required: true,
      },
      coordinates: {
        type: [Number],
        required: true,
        validate: {
          validator: function (val) {
            return (
              Array.isArray(val) &&
              val.length === 2 &&
              typeof val[0] === 'number' &&
              typeof val[1] === 'number'
            );
          },
          message: 'Coordinates must be an array of two numbers: [longitude, latitude]',
        },
      },
    },
    aiDetection: {
      detectedObject: {
        type: String,
      },
      primaryIssue: {
        type: String,
      },
      suggestedCategory: {
        type: String,
      },
      confidence: {
        type: Number,
      },
      detections: [
        {
          className: {
            type: String,
          },
          confidence: {
            type: Number,
          },
          bbox: [
            {
              type: Number,
            },
          ],
        },
      ],
      severityScore: {
        type: Number,
      },
      severityExplanation: {
        type: String,
      },
      modelVersion: {
        type: String,
      },
      supportsCivicDetection: {
        type: Boolean,
      },
      isLowConfidence: {
        type: Boolean,
      },
      needsManualVerification: {
        type: Boolean,
      },
      analyzedAt: {
        type: Date,
      },
    },
    aiSeverity: {
      type: String,
      enum: ['Low', 'Medium', 'High', 'Critical'],
    },
    aiAnalysisStatus: {
      type: String,
      enum: ['issue_detected', 'no_issue_detected', 'unavailable', 'unsupported_model'],
    },
    duplicateCheck: {
      isDuplicate: {
        type: Boolean,
      },
      duplicateOf: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Complaint',
      },
      similarityScore: {
        type: Number,
      },
    },
    supportCount: {
      type: Number,
      default: 0,
      min: 0,
    },
    supporters: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
      },
    ],
    priorityScore: {
      type: Number,
      default: 0,
      min: 0,
      max: 100,
      index: true,
    },
    priorityLevel: {
      type: String,
      enum: ['Low', 'Medium', 'High', 'Critical'],
      default: 'Medium',
    },
    priorityUpdatedAt: {
      type: Date,
    },
    locationVerification: {
      verified: {
        type: Boolean,
      },
      status: {
        type: String,
        enum: ['not_checked', 'available', 'unavailable', 'error'],
        default: 'not_checked',
      },
      source: {
        type: String,
      },
      imageryDate: {
        type: String,
      },
      panoId: {
        type: String,
      },
      referenceUrl: {
        type: String,
      },
      note: {
        type: String,
      },
      checkedAt: {
        type: Date,
      },
    },
    department: {
      type: String,
      trim: true,
      index: true,
    },
    zone: {
      type: String,
      trim: true,
      index: true,
    },
    ward: {
      type: String,
      trim: true,
      index: true,
    },
    areaName: {
      type: String,
      trim: true,
    },
    withdrawnBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
    },
    withdrawnAt: {
      type: Date,
    },
    withdrawalReason: {
      type: String,
      trim: true,
      maxlength: 500,
    },
    verifiedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
    },
    verifiedAt: {
      type: Date,
    },
    assignedTo: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
    },
    assignedTeamName: {
      type: String,
      trim: true,
    },
    assignedTeamId: {
      type: String,
      trim: true,
    },
    assignedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
    },
    assignedAt: {
      type: Date,
    },
    startedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
    },
    startedAt: {
      type: Date,
    },
    resolutionNote: {
      type: String,
      trim: true,
    },
    resolvedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
    },
    resolvedAt: {
      type: Date,
    },
    resolvedImageUrl: {
      type: String,
      trim: true,
    },
    feedback: {
      rating: {
        type: Number,
        min: 1,
        max: 5,
      },
      comment: {
        type: String,
        trim: true,
        maxlength: 500,
      },
      submittedBy: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
      },
      submittedAt: {
        type: Date,
      },
    },
  },
  {
    timestamps: true,
  }
);

// 2dsphere index for geospatial queries (nearby complaint search, duplicate clustering)
complaintSchema.index({ location: '2dsphere' });

const Complaint = mongoose.model('Complaint', complaintSchema);

module.exports = Complaint;
